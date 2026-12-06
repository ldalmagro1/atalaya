import type { AddressInfo } from 'node:net';
import type { FastifyInstance } from 'fastify';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  BacklogChange,
  BacklogChangeListResponse,
  ChangePreview,
  JiraConfig,
  MCP_CLIENT_HEADER,
  MCP_CLIENT_VALUE,
  Repo,
  defaultRepoConfig,
  type ChangeOp,
  type TaskIssue,
} from '@atalaya/contracts';
import { listenLocal, type CachedTaskReader, type Db, type TaskProvider } from '@atalaya/core';
import { buildApp } from './app.js';
import { createMcpServer } from './mcp/mcp-server.js';
import { startMcpService, TOKEN, type McpTestService } from './mcp-test-service.js';
import { createTestDb } from './test-db.js';
import { fakeGitHub } from './test-github.js';

const WEB = 'http://127.0.0.1:5173';
const INTERNAL = { 'x-atalaya-internal-token': TOKEN };

const issue: TaskIssue = {
  key: 'DEMO-1',
  id: '10001',
  url: 'https://ejemplo.test/browse/DEMO-1',
  summary: 'Título viejo',
  description: null,
  type: 'story',
  status: { name: 'To Do', category: 'todo' },
  points: null,
  assignee: null,
  epicKey: null,
  parentKey: null,
  labels: [],
  sprintIds: [],
  links: [],
  createdAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-01T10:00:00.000Z',
  resolvedAt: null,
};

const rename: ChangeOp = {
  type: 'update_fields',
  key: 'DEMO-1',
  before: { summary: 'Título viejo' },
  after: { summary: 'Título nuevo' },
};

/** Un Jira con un solo issue, en memoria. */
function fakeJira() {
  const state = { issue: { ...issue }, writes: 0, invalidations: 0 };
  const reader = {
    getIssue: async () => ({ data: { ...state.issue }, cachedAt: 'x', stale: false }),
    listSprints: async () => ({ data: [], cachedAt: 'x', stale: false }),
    invalidate: () => {
      state.invalidations += 1;
      return 0;
    },
  } as unknown as CachedTaskReader;
  const tasks = {
    updateIssue: async (_c: unknown, _key: string, changes: { summary?: string }) => {
      state.writes += 1;
      Object.assign(state.issue, changes);
    },
  } as unknown as TaskProvider;
  return { state, backlogJira: { reader, tasks } };
}

describe('cambios al backlog (rutas)', () => {
  let app: FastifyInstance;
  let db: Db;
  let jira: ReturnType<typeof fakeJira>;

  async function start(options: { jira?: boolean } = {}) {
    jira = fakeJira();
    db = createTestDb();
    app = await buildApp({
      db,
      internalToken: TOKEN,
      tools: [],
      octokit: fakeGitHub(),
      backlogJira: options.jira === false ? null : jira.backlogJira,
      logger: { level: 'silent' },
    });
  }

  beforeEach(() => start());
  afterEach(async () => {
    await app.close();
    db.close();
  });

  async function createRepo(writeEnabled = true) {
    const created = Repo.parse(
      (
        await app.inject({
          method: 'POST',
          url: '/api/repos',
          payload: { owner: 'acme', name: 'api' },
        })
      ).json(),
    );
    const config = {
      ...defaultRepoConfig(),
      jira: JiraConfig.parse({ projectKey: 'DEMO', writeEnabled }),
    };
    await app.inject({ method: 'PUT', url: `/api/repos/${created.id}/config`, payload: config });
    return created;
  }

  const register = (repoId: number, payload: object = {}) =>
    app.inject({
      method: 'POST',
      url: '/internal/backlog-changes',
      headers: INTERNAL,
      payload: {
        repoId,
        originTool: 'linter',
        title: 'Corregir título',
        ops: [rename],
        ...payload,
      },
    });
  const preview = async (id: number) =>
    ChangePreview.parse((await app.inject({ url: `/api/backlog-changes/${id}/preview` })).json());
  const post = (path: string, payload?: object, origin: string | null = WEB) =>
    app.inject({
      method: 'POST',
      url: `/api/backlog-changes/${path}`,
      headers: origin ? { origin } : {},
      ...(payload ? { payload } : {}),
    });

  it('recorre el flujo: registrar, vista previa, aplicar, historial y deshacer', async () => {
    const repo = await createRepo();
    const registered = await register(repo.id);
    expect(registered.statusCode).toBe(201);
    const { id, reviewUrl } = registered.json();
    expect(reviewUrl).toBe(`/backlog-changes?change=${id}`);

    const view = await preview(id);
    expect(view).toMatchObject({ status: 'pending', writeEnabled: true, hasConflicts: false });
    expect(view.ops[0]!.rows[0]).toEqual({
      label: 'Título',
      before: 'Título viejo',
      after: 'Título nuevo',
    });
    expect(jira.state.writes).toBe(0);

    const applied = await post(`${id}/apply`, { previewHash: view.previewHash });
    expect(applied.statusCode).toBe(200);
    expect(BacklogChange.parse(applied.json()).status).toBe('applied');
    expect(jira.state.issue.summary).toBe('Título nuevo');
    expect(jira.state.invalidations).toBe(1);

    const history = BacklogChangeListResponse.parse(
      (await app.inject({ url: `/api/backlog-changes?repo=${repo.id}` })).json(),
    );
    expect(history.changes.map((change) => [change.id, change.status])).toEqual([[id, 'applied']]);

    const undone = await post(`${id}/undo`);
    expect(BacklogChange.parse(undone.json()).status).toBe('undone');
    expect(jira.state.issue.summary).toBe('Título viejo');
  });

  it('409 PREVIEW_MISMATCH con otro hash y 409 CONFLICT con los campos afectados', async () => {
    const repo = await createRepo();
    const { id } = (await register(repo.id)).json();
    const mismatch = await post(`${id}/apply`, { previewHash: 'b'.repeat(64) });
    expect(mismatch).toMatchObject({ statusCode: 409 });
    expect(mismatch.json().code).toBe('PREVIEW_MISMATCH');

    jira.state.issue.summary = 'Editado en Jira';
    const view = await preview(id);
    const conflict = await post(`${id}/apply`, { previewHash: view.previewHash });
    expect(conflict.statusCode).toBe(409);
    expect(conflict.json()).toMatchObject({
      code: 'CONFLICT',
      conflicts: [{ opIndex: 0, key: 'DEMO-1', fields: ['Título'] }],
    });
    expect(jira.state.writes).toBe(0);
  });

  it('con writeEnabled en falso: 403 WRITE_DISABLED y la vista previa lo avisa', async () => {
    const repo = await createRepo(false);
    const { id } = (await register(repo.id)).json();
    const view = await preview(id);
    expect(view.writeEnabled).toBe(false);
    const res = await post(`${id}/apply`, { previewHash: view.previewHash });
    expect(res.statusCode).toBe(403);
    expect(res.json().code).toBe('WRITE_DISABLED');
    expect(jira.state.writes).toBe(0);
  });

  it('descartar: exige el Origin de la web, deja el cambio descartado y no escribe en Jira', async () => {
    const repo = await createRepo();
    const { id } = (await register(repo.id)).json();
    const blocked = await post(`${id}/discard`, undefined, null);
    expect(blocked.statusCode).toBe(403);
    expect(blocked.json().code).toBe('ORIGIN_NOT_ALLOWED');

    const res = await post(`${id}/discard`);
    expect(res.statusCode).toBe(200);
    expect(BacklogChange.parse(res.json()).status).toBe('discarded');
    expect((await post(`${id}/discard`)).json().code).toBe('CHANGE_NOT_PENDING');
    expect((await post(`${id}/apply`, { previewHash: 'a'.repeat(64) })).json().code).toBe(
      'CHANGE_NOT_PENDING',
    );
    expect(jira.state.writes).toBe(0);
  });

  it('sin credenciales de Jira: 503 JIRA_NOT_CONFIGURED', async () => {
    await app.close();
    await start({ jira: false });
    const repo = await createRepo();
    const { id } = (await register(repo.id)).json();
    for (const res of [
      await app.inject({ url: `/api/backlog-changes/${id}/preview` }),
      await post(`${id}/apply`, { previewHash: 'a'.repeat(64) }),
      await post(`${id}/undo`),
    ]) {
      expect(res.statusCode).toBe(503);
      expect(res.json().code).toBe('JIRA_NOT_CONFIGURED');
    }
  });

  describe('Origin de las escrituras', () => {
    it.each([
      ['sin Origin', null],
      ['de otro sitio', 'https://malo.example'],
      ['de la web publicada sin Access', 'https://atalaya.lucasdalmagro.com'],
    ])('aplicar y deshacer %s: 403 ORIGIN_NOT_ALLOWED y no escribe', async (_name, origin) => {
      const repo = await createRepo();
      const { id } = (await register(repo.id)).json();
      const view = await preview(id);
      for (const res of [
        await post(`${id}/apply`, { previewHash: view.previewHash }, origin),
        await post(`${id}/undo`, undefined, origin),
      ]) {
        expect(res.statusCode).toBe(403);
        expect(res.json().code).toBe('ORIGIN_NOT_ALLOWED');
      }
      expect(jira.state.writes).toBe(0);
    });

    it('acepta también el origen de la web servida por el propio gateway', async () => {
      const repo = await createRepo();
      const { id } = (await register(repo.id)).json();
      const view = await preview(id);
      const res = await app.inject({
        method: 'POST',
        url: `/api/backlog-changes/${id}/apply`,
        headers: { origin: 'http://127.0.0.1:3001', host: '127.0.0.1:3001' },
        payload: { previewHash: view.previewHash },
      });
      expect(res.statusCode).toBe(200);
    });
  });

  describe('validación', () => {
    it('el body de apply y los ids se validan', async () => {
      const repo = await createRepo();
      const { id } = (await register(repo.id)).json();
      expect((await post(`${id}/apply`, { previewHash: 'corto' })).statusCode).toBe(400);
      expect((await post(`${id}/apply`, {})).statusCode).toBe(400);
      expect((await post('abc/undo')).statusCode).toBe(400);
      expect((await post('999/undo')).json().code).toBe('BACKLOG_CHANGE_NOT_FOUND');
      expect((await app.inject({ url: '/api/backlog-changes' })).statusCode).toBe(400);
      expect((await app.inject({ url: '/api/backlog-changes?repo=999' })).statusCode).toBe(404);
    });

    it('la ruta interna exige el token y valida el cambio', async () => {
      const repo = await createRepo();
      const noToken = await app.inject({
        method: 'POST',
        url: '/internal/backlog-changes',
        payload: { repoId: repo.id },
      });
      expect(noToken.statusCode).toBe(401);
      expect((await register(repo.id, { ops: [] })).statusCode).toBe(400);
      expect((await register(repo.id, { extra: true })).statusCode).toBe(400);
      expect((await register(999)).json().code).toBe('REPO_NOT_FOUND');
      const foreign = await register(repo.id, { ops: [{ ...rename, key: 'OTRO-1' }] });
      expect(foreign.json().code).toBe('INVALID_CHANGE_SET');
    });

    it('un cambio registrado no escribe nada en Jira', async () => {
      const repo = await createRepo();
      await register(repo.id);
      expect(jira.state.writes).toBe(0);
    });
  });
});

describe('aplicar y deshacer no son herramientas MCP', () => {
  let service: McpTestService;
  let gateway: FastifyInstance;
  let gatewayUrl: string;

  beforeEach(async () => {
    service = await startMcpService();
    gateway = await buildApp({
      db: createTestDb(),
      internalToken: TOKEN,
      tools: [{ id: 'pr_reviewer', baseUrl: service.baseUrl }],
      backlogJira: fakeJira().backlogJira,
      healthTimeoutMs: 500,
      proxyTimeoutMs: 2000,
      logger: { level: 'silent' },
    });
    await listenLocal(gateway, 0);
    gatewayUrl = `http://127.0.0.1:${(gateway.server.address() as AddressInfo).port}`;
  });

  afterEach(async () => {
    await gateway.close();
    await service.app.close();
  });

  /** Lo único que ofrece el servicio de prueba: nada de cambios al backlog. */
  const EXPECTED_TOOLS = ['pr_reviewer_get_pr', 'pr_reviewer_save_draft'];
  const EXPECTED_PROMPTS = ['pr_reviewer_review'];
  const sorted = (entries: { name: string }[]) => entries.map((entry) => entry.name).sort();

  it('GET /api/mcp/manifest no los lista', async () => {
    const res = await gateway.inject({
      method: 'GET',
      url: '/api/mcp/manifest',
      headers: { [MCP_CLIENT_HEADER]: MCP_CLIENT_VALUE },
    });
    const body = res.json() as { tools: { name: string }[]; prompts: { name: string }[] };
    // Lista exacta: una herramienta de más, aplicar o deshacer incluidas, rompe este test.
    expect(sorted(body.tools)).toEqual(EXPECTED_TOOLS);
    expect(sorted(body.prompts)).toEqual(EXPECTED_PROMPTS);
    expect(JSON.stringify(body)).not.toMatch(/backlog-changes/);
  });

  it('la lista de herramientas MCP no los incluye y llamarlos falla', async () => {
    const server = createMcpServer({
      gatewayUrl,
      log: () => undefined,
      manifestTimeoutMs: 1000,
      callTimeoutMs: 2000,
    });
    const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: 'prueba', version: '0.0.0' });
    await Promise.all([server.connect(serverSide), client.connect(clientSide)]);
    const { tools } = await client.listTools();
    // El servidor MCP ofrece exactamente lo del manifiesto, sin nada propio del gateway.
    expect(sorted(tools)).toEqual(EXPECTED_TOOLS);
    for (const name of ['backlog_changes_apply', 'backlog_changes_undo', 'gateway_backlog_apply']) {
      const result = await client.callTool({ name, arguments: { id: 1 } });
      expect(result.isError).toBe(true);
    }
    await client.close();
  });

  it('el gateway no ofrece esas rutas por /api/mcp ni por /mcp', async () => {
    for (const url of ['/api/mcp/backlog-changes/1/apply', '/api/mcp/tools/backlog_apply']) {
      const res = await gateway.inject({
        method: 'POST',
        url,
        headers: { [MCP_CLIENT_HEADER]: MCP_CLIENT_VALUE, origin: WEB },
        payload: {},
      });
      expect(res.statusCode).toBeGreaterThanOrEqual(400);
    }
  });
});
