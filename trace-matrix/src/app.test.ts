import { afterEach, describe, expect, it } from 'vitest';
import {
  defaultRepoConfig,
  JiraConfig,
  TraceScan,
  TraceScanSummary,
  type Repo,
} from '@atalaya/contracts';
import {
  createTaskAccess,
  GitHubRepoProvider,
  INTERNAL_TOKEN_HEADER,
  openDatabase,
  type Db,
} from '@atalaya/core';
import { buildApp } from './app.js';
import { migrate } from './db.js';
import { createGatewayClient } from './gateway-client.js';
import { MAX_TEST_FILES } from './scan/scan.js';
import { KEPT_SCANS } from './scan/store.js';
import { fakeGitHub, loadFixture, type GitHubFixture } from './testing/fake-github.js';
import { TOOL_ID } from './tool.js';

const TOKEN = 't'.repeat(32);
const NOW = new Date('2026-12-13T15:00:00.000Z');

function repo(change: (config: Repo['config']) => void = () => {}): Repo {
  const config = defaultRepoConfig();
  config.jira = JiraConfig.parse({ projectKey: 'DEMO' });
  change(config);
  return { id: 1, owner: 'acme', name: 'api', config, createdAt: 'x', updatedAt: 'x' };
}

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

const opened: Db[] = [];
afterEach(() => {
  for (const db of opened.splice(0)) db.close();
});

interface World {
  repo?: Repo;
  /** `false`: sin `GITHUB_TOKEN`. */
  github?: boolean;
  fixture?: GitHubFixture;
  now?: () => Date;
  /** Una base ya migrada, para simular un reinicio. */
  db?: Db;
}

function setup(world: World = {}) {
  const db = world.db ?? openDatabase({ path: ':memory:' });
  if (!world.db) {
    opened.push(db);
    migrate(db);
  }
  const github = fakeGitHub(world.fixture);
  const gateway = createGatewayClient({
    baseUrl: 'http://127.0.0.1:3001',
    internalToken: TOKEN,
    fetchFn: async () => json(200, world.repo ?? repo()),
  });
  const app = buildApp({
    internalToken: TOKEN,
    gateway,
    provider: world.github === false ? null : new GitHubRepoProvider(github.api, db),
    db,
    // Los escaneos no leen Jira.
    jira: createTaskAccess({ db, gateway, apiToken: null }),
    now: world.now ?? (() => NOW),
    logger: { stream: { write: () => {} } },
  });
  const post = async (body: unknown = { repo: 'acme/api' }, token = TOKEN) => {
    const response = await app.inject({
      method: 'POST',
      url: '/scans',
      headers: { [INTERNAL_TOKEN_HEADER]: token },
      payload: body as object,
    });
    return { status: response.statusCode, body: response.json() };
  };
  const get = async (id: number | string) => {
    const response = await app.inject({
      method: 'GET',
      url: `/scans/${id}`,
      headers: { [INTERNAL_TOKEN_HEADER]: TOKEN },
    });
    return { status: response.statusCode, body: response.json() };
  };
  /** Consulta el escaneo hasta que deja de estar en curso. */
  const settled = async (id: number): Promise<TraceScan> => {
    for (let i = 0; i < 400; i += 1) {
      const scan = TraceScan.parse((await get(id)).body);
      if (scan.status !== 'running') return scan;
      await new Promise((done) => setTimeout(done, 5));
    }
    throw new Error(`El escaneo ${id} no terminó`);
  };
  /**
   * Escanea y espera: el cuerpo es el resumen si terminó, el escaneo si falló o el error si el
   * pedido no se aceptó.
   */
  const scan = async (body?: unknown, token?: string) => {
    const started = await post(body, token);
    if (started.status !== 202) return started;
    const final = await settled(started.body.scanId as number);
    return { status: started.status, body: final.status === 'done' ? final.summary : final };
  };
  return { app, db, github, post, get, settled, scan };
}

describe('servicio', () => {
  it('exige el token interno', async () => {
    const { scan } = setup();
    expect((await scan(undefined, 'otro'.repeat(8))).status).toBe(401);
  });

  it('responde la salud y el manifiesto con la configuración por defecto', async () => {
    const { app } = setup();
    const health = await app.inject({
      url: '/internal/health',
      headers: { [INTERNAL_TOKEN_HEADER]: TOKEN },
    });
    expect(health.statusCode).toBe(200);
    const manifest = await app.inject({
      url: '/internal/manifest',
      headers: { [INTERNAL_TOKEN_HEADER]: TOKEN },
    });
    expect(manifest.statusCode).toBe(200);
    expect(manifest.json()).toMatchObject({
      id: TOOL_ID,
      name: 'Matriz de trazabilidad',
      defaultSettings: { baseBranch: null, ignoreBranches: [] },
    });
  });
});

describe('POST /scans', () => {
  it('encuentra las referencias de cada origen y guarda el escaneo', async () => {
    const { scan, db } = setup({
      repo: repo((config) => {
        config.tools[TOOL_ID] = {
          enabled: true,
          settings: {
            testGlobs: ['**/*.test.ts', '**/test_*.py'],
            ignoreBranches: ['dependabot/**'],
          },
        };
      }),
    });
    const response = await scan();
    expect(response.status).toBe(202);
    const summary = TraceScanSummary.parse(response.body);
    expect(summary).toMatchObject({
      repo: 'acme/api',
      baseBranch: 'main',
      headSha: 'a'.repeat(40),
      scannedAt: NOW.toISOString(),
      testFiles: 2,
      warnings: ['TEST_FILES_SKIPPED'],
    });

    const rows = db
      .prepare(
        `SELECT issue_key AS key, source_type AS type, source_id AS id, location, source_url AS url
         FROM tracematrix_refs WHERE scan_id = ? ORDER BY id`,
      )
      .all(summary.scanId) as {
      key: string;
      type: string;
      id: string;
      location: string;
      url: string;
    }[];
    const keysOf = (type: string) =>
      [...new Set(rows.filter((r) => r.type === type).map((r) => r.key))].sort((a, b) =>
        a.localeCompare(b, 'en', { numeric: true }),
      );

    // `dependabot/npm/demo-8` queda afuera por `ignoreBranches`.
    expect(keysOf('branch')).toEqual(['DEMO-7', 'DEMO-12']);
    expect(keysOf('commit')).toEqual(['DEMO-1', 'DEMO-2', 'DEMO-3']);
    expect(keysOf('pull_request')).toEqual(['DEMO-7', 'DEMO-12', 'DEMO-13']);
    // Ni los datos de la prueba (DEMO-99, DEMO-98) ni un archivo que no es prueba (DEMO-50).
    expect(keysOf('test')).toEqual([
      'DEMO-12',
      'DEMO-14',
      'DEMO-16',
      'DEMO-20',
      'DEMO-21',
      'DEMO-22',
    ]);
    expect(summary.refs).toEqual({ branch: 2, commit: 3, pull_request: 4, test: 7 });
    expect(summary.issues).toBe(11);

    expect(rows.find((r) => r.type === 'branch' && r.key === 'DEMO-12')).toMatchObject({
      id: 'feature/DEMO-12-login',
      url: 'https://github.com/acme/api/tree/feature/DEMO-12-login',
    });
    expect(rows.find((r) => r.type === 'pull_request' && r.key === 'DEMO-7')).toMatchObject({
      id: '2',
      location: 'head_ref',
      url: 'https://github.com/acme/api/pull/2',
    });
    expect(rows.find((r) => r.type === 'test' && r.key === 'DEMO-22')).toMatchObject({
      id: 'tests/test_pagos.py',
      location: 'tests/test_pagos.py:6',
      url: `https://github.com/acme/api/blob/${'a'.repeat(40)}/tests/test_pagos.py#L6`,
    });

    const similar = db
      .prepare(
        `SELECT found_key AS found, suggested_key AS suggested, source_type AS type
         FROM tracematrix_similar_refs WHERE scan_id = ? ORDER BY id`,
      )
      .all(summary.scanId);
    expect(similar).toEqual([
      { found: 'DMO-5', suggested: 'DEMO-5', type: 'branch' },
      { found: 'DEMO_4', suggested: 'DEMO-4', type: 'commit' },
      { found: 'demo_15', suggested: 'DEMO-15', type: 'test' },
      { found: 'DMO-17', suggested: 'DEMO-17', type: 'test' },
    ]);
    expect(summary.similarRefs).toBe(4);
  });

  it('un segundo escaneo sin cambios solo revalida y no vuelve a leer commits, árbol ni archivos', async () => {
    const { scan, github } = setup();
    expect((await scan()).status).toBe(202);
    const first = { ...github.calls };
    expect(first).toMatchObject({ listCommits: 1, getTree: 1 });
    expect(first.getBlob).toBeGreaterThan(0);

    const second = await scan();
    expect(second.status).toBe(202);
    expect(github.calls).toEqual({
      ...first,
      'repos.get': first['repos.get'] + 1,
      listBranches: first.listBranches + 1,
      'pulls.list': first['pulls.list'] + 1,
    });
    expect(github.notModified).toEqual({ 'repos.get': 1, listBranches: 1, 'pulls.list': 1 });
  });

  it(`guarda solo los últimos ${KEPT_SCANS} escaneos del repositorio`, async () => {
    const { scan, db } = setup();
    const ids: number[] = [];
    for (let i = 0; i < KEPT_SCANS + 2; i += 1) ids.push((await scan()).body.scanId as number);
    const kept = db.prepare(`SELECT id FROM tracematrix_scans ORDER BY id`).all() as {
      id: number;
    }[];
    expect(kept.map((row) => row.id)).toEqual(ids.slice(-KEPT_SCANS));
    const orphans = db
      .prepare(
        `SELECT COUNT(*) AS n FROM tracematrix_refs WHERE scan_id NOT IN (SELECT id FROM tracematrix_scans)`,
      )
      .get() as { n: number };
    expect(orphans.n).toBe(0);
  });

  it('avisa si GitHub recortó el árbol', async () => {
    const fixture = loadFixture();
    fixture.tree.truncated = true;
    const { scan } = setup({ fixture });
    expect((await scan()).body.warnings).toEqual(['TREE_TRUNCATED', 'TEST_FILES_SKIPPED']);
  });

  it('no pide los archivos de más de 1 MB ni los binarios', async () => {
    const fixture = loadFixture();
    fixture.tree.tree.push({
      path: 'tests/datos/logo.PNG',
      type: 'blob',
      sha: '9'.repeat(40),
      size: 10,
    });
    const { scan, github } = setup({ fixture });
    const { body } = await scan();
    expect(body).toMatchObject({ testFiles: 2, warnings: ['TEST_FILES_SKIPPED'] });
    // Solo los dos archivos de prueba de texto: ni el de 2 MB ni la imagen.
    expect(github.calls.getBlob).toBe(2);
  });

  it(`lee hasta ${MAX_TEST_FILES} archivos de prueba y avisa del resto`, async () => {
    const fixture = loadFixture();
    const sha = '6'.repeat(40);
    for (let i = 0; i <= MAX_TEST_FILES; i += 1) {
      fixture.tree.tree.push({ path: `src/extra/c${i}.test.ts`, type: 'blob', sha, size: 363 });
    }
    const { scan } = setup({ fixture });
    const { body } = await scan();
    expect(body.testFiles).toBe(MAX_TEST_FILES);
    expect(body.warnings).toEqual(['TEST_FILES_SKIPPED', 'TEST_FILES_TRUNCATED']);
  });

  it('con más de 1.000 ramas pide la base aparte si no está en la lista', async () => {
    const fixture = loadFixture();
    const base = fixture.branches.find((branch) => branch.name === 'main')!;
    fixture.branches = Array.from({ length: 1000 }, (_, i) => ({
      name: `rama-${i}`,
      commit: { sha: base.commit.sha },
    }));
    fixture.hiddenBranches = [base];
    const { scan, github } = setup({ fixture });
    const { status, body } = await scan();
    expect(status).toBe(202);
    expect(body).toMatchObject({ baseBranch: 'main', headSha: base.commit.sha });
    expect(body.warnings).toContain('BRANCHES_TRUNCATED');
    expect(github.calls.getBranch).toBe(1);
  });

  it('con la lista de ramas completa no pide la base aparte', async () => {
    const { scan, github } = setup({
      repo: repo((config) => {
        config.github.defaultBranch = 'develop';
      }),
    });
    await scan();
    expect(github.calls.getBranch).toBeUndefined();
  });

  it('usa la rama base de la configuración y, si no existe, el escaneo falla con el motivo', async () => {
    const { scan } = setup({
      repo: repo((config) => {
        config.github.defaultBranch = 'develop';
      }),
    });
    expect(await scan()).toMatchObject({
      status: 202,
      body: {
        status: 'failed',
        repo: 'acme/api',
        finishedAt: NOW.toISOString(),
        error: { code: 'BASE_BRANCH_NOT_FOUND', message: expect.stringContaining('develop') },
      },
    });
  });

  it('un error de GitHub deja el escaneo fallido con el error traducido', async () => {
    const { scan, github } = setup();
    github.api.git.getTree = async () => {
      throw new TypeError('detalle interno');
    };
    const { body } = await scan();
    expect(body).toMatchObject({ status: 'failed', error: { code: 'GITHUB_UNAVAILABLE' } });
    expect(JSON.stringify(body)).not.toContain('detalle interno');
  });

  it('responde 202 enseguida y el escaneo sigue en segundo plano', async () => {
    const { post, get, settled, github } = setup();
    let release!: () => void;
    const gate = new Promise<void>((done) => (release = done));
    const getTree = github.api.git.getTree;
    github.api.git.getTree = async (params) => {
      await gate;
      return getTree(params);
    };

    const started = await post();
    expect(started).toEqual({
      status: 202,
      body: { status: 'running', scanId: 1, repo: 'acme/api', startedAt: NOW.toISOString() },
    });
    expect((await get(1)).body).toMatchObject({ status: 'running' });
    // Mientras corre, otro pedido del mismo repositorio devuelve el mismo escaneo.
    expect(await post({ repo: 'ACME/api' })).toMatchObject({
      status: 202,
      body: { status: 'running', scanId: 1 },
    });

    release();
    const done = await settled(1);
    expect(done).toMatchObject({ status: 'done', summary: { scanId: 1 } });
    expect(github.calls.getTree).toBe(1);
  });

  it('al cerrar espera los escaneos en curso', async () => {
    const { app, post, github, db } = setup();
    let release!: () => void;
    const gate = new Promise<void>((done) => (release = done));
    const getTree = github.api.git.getTree;
    github.api.git.getTree = async (params) => {
      await gate;
      return getTree(params);
    };
    await post();
    const closed = app.close();
    release();
    await closed;
    const row = db.prepare(`SELECT status FROM tracematrix_scans`).get() as { status: string };
    expect(row.status).toBe('done');
  });

  it('guarda solo el último escaneo fallido del repositorio', async () => {
    const { scan, db } = setup({
      repo: repo((config) => {
        config.github.defaultBranch = 'develop';
      }),
    });
    await scan();
    const last = (await scan()).body as { scanId: number };
    const failed = db.prepare(`SELECT id FROM tracematrix_scans WHERE status = 'failed'`).all() as {
      id: number;
    }[];
    expect(failed).toEqual([{ id: last.scanId }]);
  });

  it.each<[string, World, number, string]>([
    [
      'deshabilitada',
      {
        repo: repo((config) => {
          config.tools[TOOL_ID] = { enabled: false, settings: {} };
        }),
      },
      403,
      'TOOL_DISABLED',
    ],
    ['sin Jira', { repo: repo((config) => void (config.jira = null)) }, 400, 'JIRA_NOT_LINKED'],
    ['sin GITHUB_TOKEN', { github: false }, 503, 'GITHUB_NOT_CONFIGURED'],
  ])('responde un error claro %s', async (_, world, status, code) => {
    const { scan } = setup(world);
    expect(await scan()).toMatchObject({ status, body: { code } });
  });

  it('no registra un escaneo si el pedido no pasa las comprobaciones', async () => {
    const { scan, db } = setup({ github: false });
    expect((await scan()).status).toBe(503);
    expect(db.prepare(`SELECT COUNT(*) AS n FROM tracematrix_scans`).get()).toEqual({ n: 0 });
  });

  it.each([{}, { repo: 'sin-barra' }, { repo: 'acme/api', extra: 1 }])(
    'rechaza un pedido inválido %#',
    async (body) => {
      const { scan } = setup();
      expect((await scan(body)).status).toBe(400);
    },
  );
});

describe('GET /scans/:id', () => {
  it('responde 404 si el escaneo no existe y 400 si el id no es válido', async () => {
    const { get } = setup();
    expect(await get(99)).toMatchObject({ status: 404, body: { code: 'SCAN_NOT_FOUND' } });
    expect((await get('abc')).status).toBe(400);
  });

  it('al arrancar marca como interrumpidos los escaneos que quedaron en curso', async () => {
    const db = openDatabase({ path: ':memory:' });
    opened.push(db);
    migrate(db);
    db.prepare(
      `INSERT INTO tracematrix_scans (repo, status, started_at) VALUES ('acme/api', 'running', ?)`,
    ).run(NOW.toISOString());
    const { get } = setup({ db });
    expect((await get(1)).body).toEqual({
      status: 'failed',
      scanId: 1,
      repo: 'acme/api',
      startedAt: NOW.toISOString(),
      finishedAt: NOW.toISOString(),
      error: { code: 'SCAN_INTERRUPTED', message: expect.stringContaining('reinici') },
    });
  });
});
