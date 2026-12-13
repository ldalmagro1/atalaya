import { afterEach, describe, expect, it } from 'vitest';
import { defaultRepoConfig, JiraConfig, SprintMapIssueList, type Repo } from '@atalaya/contracts';
import { INTERNAL_TOKEN_HEADER, openDatabase, type Db } from '@atalaya/core';
import { buildApp } from './app.js';
import { migrate } from './db.js';
import { createGatewayClient } from './gateway-client.js';
import { createJiraAccess } from './jira.js';
import { SnapshotStore } from './snapshots.js';

const TOKEN = 't'.repeat(32);
const API_TOKEN = 'valor-api-de-prueba';
const OAUTH_TOKEN = 'valor-oauth-de-prueba';

function repo(change: (config: Repo['config']) => void = () => {}): Repo {
  const config = defaultRepoConfig();
  config.jira = JiraConfig.parse({
    projectKey: 'DEMO',
    boardId: '1',
    storyPointsField: 'customfield_1',
  });
  change(config);
  return { id: 1, owner: 'ejemplo', name: 'repo', config, createdAt: 'x', updatedAt: 'x' };
}

const blocks = (side: 'inwardIssue' | 'outwardIssue', key: string) => ({
  type: { name: 'Blocks' },
  [side]: { key },
});

const raw = (key: string, links: unknown[] = [], extra: Record<string, unknown> = {}) => ({
  id: key.replace('DEMO-', '10'),
  key,
  fields: {
    summary: `Historia ${key}`,
    issuetype: { name: 'Story' },
    status: { name: 'To Do', statusCategory: { key: 'new' } },
    customfield_1: 3,
    issuelinks: links,
    created: '2026-12-01T12:00:00.000+0000',
    updated: '2026-12-01T12:00:00.000+0000',
    ...extra,
  },
});

const ISSUES = [
  raw('DEMO-1', [blocks('inwardIssue', 'DEMO-9')], {
    parent: { key: 'DEMO-50', fields: { issuetype: { name: 'Epic' } } },
    customfield_2: [{ id: 7 }],
  }),
  raw('DEMO-9', [blocks('outwardIssue', 'DEMO-1')]),
  raw('DEMO-50', [], { issuetype: { name: 'Epic' } }),
  raw('DEMO-2', [
    {
      type: { name: 'Blocks' },
      inwardIssue: {
        key: 'DEMO-8',
        fields: { status: { name: 'Done', statusCategory: { key: 'done' } } },
      },
    },
    blocks('inwardIssue', 'DEMO-9'),
  ]),
];

interface World {
  repo?: Repo;
  /** Respuesta de `/internal/jira/credentials`; por defecto, sin conexión OAuth. */
  credentials?: () => [number, unknown];
  apiToken?: boolean;
  /** Estado con el que Jira rechaza todo pedido. */
  jiraStatus?: () => number | null;
  /** Clave que Jira no deja ver: rechaza toda búsqueda que la incluya. */
  hidden?: string;
  /** Lo que devuelve la búsqueda del sprint; por defecto, `DEMO-1`. */
  sprint?: unknown[];
}

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

const oauth = (): [number, unknown] => [
  200,
  {
    accessToken: OAUTH_TOKEN,
    apiBaseUrl: 'https://api.atlassian.com/ex/jira/nube-1',
    siteUrl: 'https://ejemplo.atlassian.net',
    expiresAt: '2026-12-08T12:00:00Z',
  },
];

const opened: Db[] = [];
afterEach(() => {
  for (const db of opened.splice(0)) db.close();
});

function setup(world: World = {}) {
  const db = openDatabase({ path: ':memory:' });
  opened.push(db);
  migrate(db);
  const calls: { url: string; authorization: string }[] = [];
  const logs: string[] = [];
  const gateway = createGatewayClient({
    baseUrl: 'http://127.0.0.1:3001',
    internalToken: TOKEN,
    fetchFn: async (url) => {
      if (String(url).endsWith('/internal/jira/credentials')) {
        const [status, body] = world.credentials?.() ?? [
          404,
          { code: 'JIRA_NOT_CONNECTED', message: 'Sin conexión.' },
        ];
        return json(status, body);
      }
      return json(200, world.repo ?? repo());
    },
  });
  const jira = createJiraAccess({
    db,
    gateway,
    apiToken:
      world.apiToken === false
        ? null
        : {
            baseUrl: 'https://ejemplo.atlassian.net',
            email: 'demo@example.com',
            apiToken: API_TOKEN,
          },
    fetchFn: async (url, init) => {
      const headers = init.headers as Record<string, string>;
      calls.push({ url, authorization: headers.Authorization! });
      const failure = world.jiraStatus?.();
      if (failure) return json(failure, { errorMessages: [] });
      const { pathname } = new URL(url);
      if (pathname.endsWith('/sprint')) {
        return json(200, { values: [{ id: 7, name: 'Sprint 7', state: 'active' }] });
      }
      if (pathname.endsWith('/field')) {
        return json(200, [{ id: 'customfield_2', name: 'Sprint', custom: true }]);
      }
      if (pathname.endsWith('/search/jql')) {
        const { jql } = JSON.parse(String(init.body)) as { jql: string };
        const wanted = /key in \(([^)]*)\)/.exec(jql)?.[1]?.split(', ');
        if (world.hidden && wanted?.includes(world.hidden)) {
          return json(400, { errorMessages: ['Una clave no existe.'] });
        }
        const issues =
          !wanted && world.sprint
            ? world.sprint
            : ISSUES.filter((issue) =>
                wanted ? wanted.includes(issue.key) : issue.key === 'DEMO-1',
              );
        return json(200, { issues, isLast: true });
      }
      return json(
        200,
        ISSUES.find((issue) => pathname.endsWith(`/${issue.key}`)),
      );
    },
  });
  const app = buildApp({
    internalToken: TOKEN,
    gateway,
    jira,
    db,
    logger: { stream: { write: (line) => void logs.push(line) } },
  });
  const get = async (url: string) => {
    const response = await app.inject({ url, headers: { [INTERNAL_TOKEN_HEADER]: TOKEN } });
    return { status: response.statusCode, body: response.json(), text: response.body };
  };
  return { app, db, get, calls, logs };
}

describe('servicio del mapa', () => {
  it('rechaza pedidos sin el token interno', async () => {
    const { app } = setup();
    const response = await app.inject({ url: '/maps?repo=ejemplo/repo' });
    expect(response.statusCode).toBe(401);
  });

  it('publica su manifiesto y valida su configuración', async () => {
    const { get, app } = setup();
    expect((await get('/internal/manifest')).body).toMatchObject({
      id: 'sprint_map',
      defaultSettings: { bottleneckThreshold: 2, staleAfterMinutes: 5 },
    });
    const invalid = await app.inject({
      method: 'POST',
      url: '/internal/settings/validate',
      headers: { [INTERNAL_TOKEN_HEADER]: TOKEN },
      payload: { settings: { bottleneckThreshold: 0 } },
    });
    expect(invalid.json()).toMatchObject({ ok: false });
  });

  it('entrega el mapa con el nodo externo y la épica, y guarda la instantánea', async () => {
    const { get, db } = setup();
    const { status, body } = await get('/maps?repo=ejemplo/repo');
    expect(status).toBe(200);
    expect(body.nodes).toMatchObject([
      { key: 'DEMO-1', external: false, blocked: true, epic: { title: 'Historia DEMO-50' } },
      { key: 'DEMO-9', external: true, title: 'Historia DEMO-9' },
    ]);
    expect(body).toMatchObject({ stale: false, warnings: [] });
    expect(new SnapshotStore(db).read('Ejemplo/Repo', '7')).toEqual(body);
  });

  it('una clave que no se puede ver no deja sin datos a las demás', async () => {
    const { get } = setup({ hidden: 'DEMO-8' });
    const { body } = await get('/issues/DEMO-2?repo=ejemplo/repo');
    expect(body.blockedBy).toMatchObject([
      { key: 'DEMO-8', title: null, status: { name: 'Done', category: 'done' } },
      { key: 'DEMO-9', title: 'Historia DEMO-9' },
    ]);
  });

  it('avisa en el mapa si no pudo leer un issue', async () => {
    const { get } = setup({ hidden: 'DEMO-9' });
    const { body } = await get('/maps?repo=ejemplo/repo');
    expect(body.warnings).toEqual(['ISSUES_NOT_READABLE', 'BLOCKER_STATUS_UNKNOWN']);
    expect(body.nodes[0]).toMatchObject({ key: 'DEMO-1', epic: { title: 'Historia DEMO-50' } });
  });

  it('no lee ni avisa por lo de fuera que no va a dibujar', async () => {
    const { get } = setup({
      sprint: [raw('DEMO-1', [blocks('outwardIssue', 'DEMO-9')])],
      hidden: 'DEMO-9',
    });
    const { body } = await get('/maps?repo=ejemplo/repo');
    expect(body.warnings).toEqual([]);
    expect(body.nodes).toMatchObject([{ key: 'DEMO-1' }]);
  });

  it('el detalle no lee issues de otro proyecto', async () => {
    const { get, calls } = setup();
    const { status, body } = await get('/issues/OTRO-1?repo=ejemplo/repo');
    expect([status, body.code]).toEqual([404, 'JIRA_ISSUE_NOT_FOUND']);
    expect(calls).toEqual([]);
  });

  it('lista los sprints del tablero', async () => {
    const { get } = setup();
    expect((await get('/sprints?repo=ejemplo/repo')).body.sprints).toMatchObject([{ id: '7' }]);
  });

  it('da el detalle con vínculos, épica, sprint y fecha de lectura', async () => {
    const { get } = setup();
    const { body } = await get('/issues/DEMO-1?repo=ejemplo/repo');
    expect(body).toMatchObject({
      blockedBy: [{ key: 'DEMO-9', title: 'Historia DEMO-9', status: { name: 'To Do' } }],
      blocking: [],
      epic: { key: 'DEMO-50', title: 'Historia DEMO-50' },
      sprint: { id: '7', name: 'Sprint 7' },
    });
    expect(Date.parse(body.readAt)).not.toBeNaN();
  });

  it.each([
    ['/maps?repo=sin-barra', 400],
    ['/maps?repo=ejemplo/repo&sprint=x', 400],
    ['/maps?repo=ejemplo/repo&sprint=99', 404],
    ['/issues/no-es-clave?repo=ejemplo/repo', 400],
  ])('rechaza %s', async (url, status) => {
    expect((await setup().get(url)).status).toBe(status);
  });

  it.each([
    ['TOOL_DISABLED', repo((c) => (c.tools.sprint_map = { enabled: false, settings: {} }))],
    ['JIRA_NOT_LINKED', repo((c) => (c.jira = null))],
    ['JIRA_BOARD_NOT_CONFIGURED', repo((c) => (c.jira!.boardId = null))],
  ])('explica %s', async (code, current) => {
    expect((await setup({ repo: current }).get('/maps?repo=ejemplo/repo')).body.code).toBe(code);
  });
});

describe('listado de issues', () => {
  const searches = (calls: { url: string }[]) =>
    calls.filter((call) => call.url.endsWith('/search/jql')).length;

  it('pagina, filtra y busca sin volver a pedir a Jira lo que ya leyó', async () => {
    const { get, calls } = setup();
    const first = await get('/issues?repo=ejemplo/repo');
    expect(first.status).toBe(200);
    expect(() => SprintMapIssueList.parse(first.body)).not.toThrow();
    const read = calls.length;
    expect(searches(calls)).toBe(1);

    await get('/issues?repo=ejemplo/repo&page=2');
    await get('/issues?repo=ejemplo/repo&q=demo-1&unassigned=true&status=To%20Do&sprint=7');
    expect(calls.length).toBe(read);

    await get('/issues?repo=ejemplo/repo&refresh=true');
    expect(searches(calls)).toBe(2);
  });

  it('rechaza filtros con otra forma sin llamar a Jira', async () => {
    const { get, calls } = setup();
    for (const query of ['sprint=activo', 'page=0', 'epic=x', 'blocked=si', 'otro=1']) {
      expect((await get(`/issues?repo=ejemplo/repo&${query}`)).status).toBe(400);
    }
    expect(calls).toEqual([]);
  });
});

describe('conexión con Jira', () => {
  it('prefiere OAuth aunque haya token de API', async () => {
    const { get, calls } = setup({ credentials: oauth });
    expect((await get('/maps?repo=ejemplo/repo')).status).toBe(200);
    expect(calls.every((call) => call.authorization === `Bearer ${OAUTH_TOKEN}`)).toBe(true);
    expect(calls[0]!.url).toMatch('https://api.atlassian.com/ex/jira/nube-1/');
  });

  it('sin OAuth usa el token de API', async () => {
    const { get, calls } = setup();
    await get('/sprints?repo=ejemplo/repo');
    expect(calls[0]!.authorization).toMatch(/^Basic /);
  });

  it('con la conexión OAuth caída no pasa al token de API', async () => {
    const { get, calls } = setup({
      credentials: () => [502, { code: 'JIRA_AUTH', message: 'Vuelva a conectar.' }],
    });
    const { status, body } = await get('/maps?repo=ejemplo/repo');
    expect([status, body.code]).toEqual([502, 'JIRA_AUTH']);
    expect(calls).toEqual([]);
  });

  it('si el gateway responde otra cosa, lo dice', async () => {
    const { get } = setup({ credentials: () => [500, {}] });
    expect((await get('/maps?repo=ejemplo/repo')).body.code).toBe('GATEWAY_UNAVAILABLE');
  });

  it('un 401 de OAuth que el gateway no puede renovar pide reconectar', async () => {
    const { get } = setup({ credentials: oauth, jiraStatus: () => 401 });
    const { body } = await get('/maps?repo=ejemplo/repo');
    expect(body.code).toBe('JIRA_AUTH');
    expect(body.message).toMatch(/vuelva a conectar/);
  });

  it('sin ninguna credencial arranca sano y explica qué falta', async () => {
    const { get } = setup({ apiToken: false });
    expect((await get('/internal/health')).status).toBe(200);
    const { status, body } = await get('/maps?repo=ejemplo/repo');
    expect([status, body.code]).toEqual([503, 'JIRA_NOT_CONFIGURED']);
  });

  it.each([
    [401, 'JIRA_AUTH', /venció o se revocó/],
    [404, 'JIRA_BOARD_NOT_FOUND', /token de API ya no sirva/],
    [500, 'JIRA_UNAVAILABLE', /Reintente/],
  ])('token de API que falla con %i', async (jiraStatus, code, message) => {
    const { get, logs } = setup({ jiraStatus: () => jiraStatus });
    const { body, text } = await get('/maps?repo=ejemplo/repo');
    expect(body.code).toBe(code);
    expect(body.message).toMatch(message);
    const encoded = Buffer.from(`demo@example.com:${API_TOKEN}`).toString('base64');
    for (const output of [text, ...logs]) {
      expect(output).not.toContain(API_TOKEN);
      expect(output).not.toContain(encoded);
    }
  });

  it('con Jira caído entrega lo guardado, marcado como desactualizado', async () => {
    let status: number | null = null;
    const { get } = setup({ jiraStatus: () => status });
    const first = await get('/maps?repo=ejemplo/repo');
    status = 503;
    const second = await get('/maps?repo=ejemplo/repo&refresh=true');
    expect(second.body).toMatchObject({ stale: true, readAt: first.body.readAt });
  });
});
