import { afterEach, describe, expect, it } from 'vitest';
import {
  defaultRepoConfig,
  JiraConfig,
  TraceMatrix,
  type Repo,
  type TaskIssue,
  type TaskQuery,
  type TaskReadOptions,
} from '@atalaya/contracts';
import {
  AppError,
  GitHubRepoProvider,
  INTERNAL_TOKEN_HEADER,
  openDatabase,
  type CachedTaskReader,
  type Db,
  type WithTaskReader,
} from '@atalaya/core';
import { buildApp } from '../app.js';
import { migrate } from '../db.js';
import { createGatewayClient } from '../gateway-client.js';
import { fakeGitHub, loadFixture, type GitHubFixture } from '../testing/fake-github.js';
import { SCAN_MAX_AGE_MS } from './runner.js';
import { KEPT_MATRICES } from './store.js';

const TOKEN = 't'.repeat(32);
const NOW = new Date('2026-12-13T15:00:00.000Z');

const opened: Db[] = [];
afterEach(() => {
  for (const db of opened.splice(0)) db.close();
});

function repo(change: (config: Repo['config']) => void = () => {}): Repo {
  const config = defaultRepoConfig();
  config.jira = JiraConfig.parse({ projectKey: 'DEMO' });
  change(config);
  return { id: 1, owner: 'acme', name: 'api', config, createdAt: 'x', updatedAt: 'x' };
}

function issue(number: number, extra: Partial<TaskIssue> = {}): TaskIssue {
  const key = `DEMO-${number}`;
  return {
    key,
    id: String(number),
    url: `https://ejemplo.atlassian.net/browse/${key}`,
    summary: `Requerimiento ${number}`,
    description: null,
    type: 'story',
    status: { name: 'Pendiente', category: 'todo' },
    points: null,
    assignee: null,
    epicKey: null,
    parentKey: null,
    labels: [],
    sprintIds: [],
    links: [],
    createdAt: '2026-12-01T00:00:00Z',
    updatedAt: '2026-12-01T00:00:00Z',
    resolvedAt: null,
    ...extra,
  };
}

/** DEMO-13 es una épica (fuera del alcance) y DEMO-14 una subtarea; el resto no existe. */
const ISSUES = [
  issue(1),
  issue(2, { type: 'bug' }),
  issue(7, { sprintIds: ['5'] }),
  issue(12, { type: 'task' }),
  issue(13, { type: 'epic' }),
  issue(14, { type: 'subtask', parentKey: 'DEMO-30' }),
  issue(30),
];

interface World {
  repo?: Repo;
  fixture?: GitHubFixture;
  issues?: TaskIssue[];
  jira?: WithTaskReader;
  db?: Db;
  /** La lectura del proyecto llega al tope y solo trae los issues con estos números. */
  firstPage?: number[];
}

function setup(world: World = {}) {
  const db = world.db ?? openDatabase({ path: ':memory:' });
  if (!world.db) {
    opened.push(db);
    migrate(db);
  }
  const issues = world.issues ?? ISSUES;
  const searches: { query: TaskQuery; refresh: boolean }[] = [];
  const reader = {
    async searchIssues(_: unknown, query: TaskQuery, options: TaskReadOptions = {}) {
      searches.push({ query, refresh: options.refresh ?? false });
      let found = issues;
      if (query.scope === 'sprint') {
        found = issues.filter((item) => item.sprintIds.includes(query.sprintId!));
      }
      const warnings = ['STORY_POINTS_FIELD_NOT_CONFIGURED'];
      if (query.scope === 'project' && world.firstPage) {
        found = issues.filter((item) => world.firstPage!.includes(Number(item.id)));
        warnings.push('JIRA_MAX_PAGES_REACHED');
      }
      if (query.scope === 'keys') {
        found = issues.filter((item) => query.keys!.includes(item.key));
        // Como Jira: una clave que no existe hace fallar la búsqueda entera.
        if (found.length < query.keys!.length) {
          throw new AppError('JIRA_QUERY_INVALID', 'no existe', 400);
        }
      }
      return {
        data: { issues: found, warnings },
        cachedAt: NOW.toISOString(),
        stale: false,
      };
    },
  } as unknown as CachedTaskReader;

  const clock = { now: NOW };
  const github = fakeGitHub(world.fixture);
  const app = buildApp({
    internalToken: TOKEN,
    gateway: createGatewayClient({
      baseUrl: 'http://127.0.0.1:3001',
      internalToken: TOKEN,
      fetchFn: async () => new Response(JSON.stringify(world.repo ?? repo())),
    }),
    provider: new GitHubRepoProvider(github.api, db),
    jira: world.jira ?? ((work) => work(reader)),
    db,
    now: () => clock.now,
    logger: { stream: { write: () => {} } },
  });

  const send = async (method: 'GET' | 'POST', url: string, payload?: object) => {
    const response = await app.inject({
      method,
      url,
      headers: { [INTERNAL_TOKEN_HEADER]: TOKEN },
      ...(payload ? { payload } : {}),
    });
    return { status: response.statusCode, body: response.json() };
  };
  const post = (body: object = {}) => send('POST', '/matrices', { repo: 'acme/api', ...body });
  const get = (id: number) => send('GET', `/matrices/${id}`);
  const settled = async (id: number): Promise<TraceMatrix> => {
    for (let i = 0; i < 400; i += 1) {
      const matrix = TraceMatrix.parse((await get(id)).body);
      if (matrix.status !== 'running') return matrix;
      await new Promise((done) => setTimeout(done, 5));
    }
    throw new Error(`La matriz ${id} no terminó`);
  };
  /** Pide una matriz y espera a que termine bien. */
  const build = async (body?: object) => {
    const started = await post(body);
    expect(started.status).toBe(202);
    const matrix = await settled(TraceMatrix.parse(started.body).matrixId);
    if (matrix.status !== 'done') throw new Error(JSON.stringify(matrix));
    return matrix;
  };
  return { app, db, github, clock, searches, send, post, get, settled, build };
}

const ids = (matrix: { rows: { id: string }[] }) => matrix.rows.map((row) => row.id);

describe('POST /matrices', () => {
  it('escanea, cruza con Jira y devuelve la matriz', async () => {
    const { build, searches } = setup();
    const matrix = await build();

    expect(matrix).toMatchObject({
      repo: 'acme/api',
      scope: { types: ['story', 'task', 'bug'], sprintId: null },
      scanId: 1,
      scannedAt: NOW.toISOString(),
      issuesReadAt: NOW.toISOString(),
      stale: false,
      warnings: ['TEST_FILES_SKIPPED'],
    });
    // La épica y la subtarea no son requerimientos del alcance. El commit sin ID es el único
    // código sin requerimiento.
    expect(ids(matrix)).toEqual(['DEMO-1', 'DEMO-2', 'DEMO-7', 'DEMO-12', 'DEMO-30', 'commits']);
    const covered = matrix.rows.filter((row) => row.status === 'covered');
    expect(matrix.coverage.total).toBe(5);
    expect(matrix.coverage.byStatus.covered).toBe(covered.length);
    expect(matrix.coverage.percent).toBe(Math.round((covered.length * 1000) / 5) / 10);
    // Con el proyecto entero leído, lo que no está no existe: no se pide nada más.
    expect(searches).toEqual([{ query: { scope: 'project' }, refresh: false }]);
    // Una key que Jira no tiene, referenciada por una prueba, es un hallazgo y no una fila.
    const unknown = matrix.findings.filter((f) => f.type === 'test_unknown_issue');
    expect(unknown.map((f) => f.issueKey)).toContain('DEMO-20');
    expect(ids(matrix)).not.toContain('DEMO-20');
  });

  it('cruza solo el alcance pedido, por tipo y por sprint', async () => {
    const { build, searches } = setup();
    const bugs = await build({ scope: { types: ['bug'] } });
    // El código sin requerimiento no depende del alcance.
    expect(ids(bugs)).toEqual(['DEMO-2', 'commits']);
    expect(bugs.coverage.total).toBe(1);

    searches.length = 0;
    const sprint = await build({ scope: { sprintId: '5' } });
    expect(ids(sprint)).toEqual(['DEMO-7', 'commits']);
    expect(searches.map((search) => search.query)).toEqual([
      { scope: 'project' },
      { scope: 'sprint', sprintId: '5' },
    ]);
  });

  it('si la lectura del proyecto llega al tope, pide por key lo que falta', async () => {
    const { build, searches } = setup({ firstPage: [1, 2] });
    const matrix = await build();
    expect(ids(matrix)).toEqual(['DEMO-1', 'DEMO-2', 'commits']);
    expect(matrix.warnings).toContain('JIRA_MAX_PAGES_REACHED');
    expect(searches.some((search) => search.query.scope === 'keys')).toBe(true);
    // DEMO-12 existe aunque no vino en la primera lectura; DEMO-20 no existe.
    const unknown = matrix.findings.filter((f) => f.type === 'test_unknown_issue');
    expect(unknown.map((f) => f.issueKey)).toContain('DEMO-20');
    expect(unknown.map((f) => f.issueKey)).not.toContain('DEMO-12');
  });

  it('las referencias a una subtarea cuentan para su historia', async () => {
    const fixture = loadFixture();
    fixture.commits.push({
      sha: '8'.repeat(40),
      html_url: 'https://github.com/acme/api/commit/8',
      commit: { message: 'DEMO-14: la subtarea' },
    });
    const { build } = setup({ fixture });
    const row = (await build()).rows.find((item) => item.id === 'DEMO-30')!;
    expect(row.refs).toContainEqual(expect.objectContaining({ id: '8'.repeat(40) }));
  });

  it('lee los commits de un PR fusionado que parece huérfano (rebase u otra rama)', async () => {
    const fixture = loadFixture();
    fixture.pulls.push({
      ...fixture.pulls[1]!,
      number: 9,
      title: 'Cambio',
      body: null,
      head: { ref: 'cambio-9', sha: '9'.repeat(40) },
      base: { ref: 'develop' },
    });
    fixture.pullCommits = {
      '9': [
        {
          sha: '7'.repeat(40),
          html_url: 'https://github.com/acme/api/commit/7',
          commit: { message: 'DEMO-30: avance' },
        },
      ],
    };
    const { build } = setup({ fixture });
    const matrix = await build();
    expect(ids(matrix)).not.toContain('pr:9');
    expect(matrix.rows.find((row) => row.id === 'DEMO-30')!.status).toBe('in_progress');
  });

  it('un PR que solo nombra una key inexistente se resuelve por sus commits', async () => {
    const fixture = loadFixture();
    fixture.pulls.push({
      ...fixture.pulls[0]!,
      number: 9,
      title: 'DEMO-999: número equivocado',
      body: null,
      head: { ref: 'cambio-9', sha: '9'.repeat(40) },
    });
    fixture.pullCommits = {
      '9': [
        {
          sha: '7'.repeat(40),
          html_url: 'https://github.com/acme/api/commit/7',
          commit: { message: 'DEMO-30: avance' },
        },
      ],
    };
    const { build } = setup({ fixture });
    expect(ids(await build())).not.toContain('pr:9');
  });

  it('un PR abierto sin ID no es huérfano si sus commits nombran un issue', async () => {
    const fixture = loadFixture();
    const pull = (number: number) => ({
      ...fixture.pulls[0]!,
      number,
      title: 'Cambio',
      body: null,
      head: { ref: `cambio-${number}`, sha: String(number).repeat(40) },
    });
    fixture.pulls.push(pull(8), pull(9));
    const message = (text: string) => ({
      sha: '7'.repeat(40),
      html_url: 'https://github.com/acme/api/commit/7',
      commit: { message: text },
    });
    fixture.pullCommits = { '8': [message('DEMO-30: avance')], '9': [message('avance')] };
    const { build, github } = setup({ fixture });
    const matrix = await build();

    expect(ids(matrix)).toContain('pr:9');
    expect(ids(matrix)).not.toContain('pr:8');
    const row = matrix.rows.find((item) => item.id === 'DEMO-30')!;
    expect(row.status).toBe('in_progress');
    expect(row.refs).toContainEqual(
      expect.objectContaining({ type: 'pull_request', id: '8', locations: ['commits'] }),
    );
    // Solo los dos PRs que no nombran nada; con la misma punta no se vuelven a pedir.
    expect(github.calls['pulls.listCommits']).toBe(2);
    await build({ refresh: true });
    expect(github.calls['pulls.listCommits']).toBe(2);
  });

  it('reutiliza un escaneo reciente y escanea de nuevo si es viejo o se pide', async () => {
    const { build, clock, searches } = setup();
    expect((await build()).scanId).toBe(1);
    clock.now = new Date(NOW.getTime() + SCAN_MAX_AGE_MS);
    expect((await build()).scanId).toBe(1);
    clock.now = new Date(NOW.getTime() + SCAN_MAX_AGE_MS + 1000);
    expect((await build()).scanId).toBe(2);
    searches.length = 0;
    expect((await build({ refresh: true })).scanId).toBe(3);
    expect(searches.every((search) => search.refresh)).toBe(true);
  });

  it('informa la cobertura de la matriz anterior del mismo pedido', async () => {
    const { build, get } = setup();
    const first = await build();
    expect(first).toMatchObject({ status: 'done', previousPercent: null });
    const second = await build();
    expect(second).toMatchObject({ previousPercent: first.coverage.percent });
    // Un alcance distinto no es la anterior.
    const other = await build({ scope: { sprintId: '5' } });
    expect(other.previousPercent).toBeNull();
    expect((await get(second.matrixId as number)).body).toMatchObject({
      previousPercent: first.coverage.percent,
    });
  });

  it('GET /matrices/latest devuelve la última terminada, o null si nunca se escaneó', async () => {
    const { build, send } = setup();
    expect(await send('GET', '/matrices/latest?repo=acme/api')).toEqual({
      status: 200,
      body: null,
    });
    await build();
    const second = await build();
    const latest = await send('GET', '/matrices/latest?repo=Acme/API');
    expect(latest.body).toMatchObject({ status: 'done', matrixId: second.matrixId });
    // Otro repositorio no la ve, y un nombre inválido se rechaza.
    expect((await send('GET', '/matrices/latest?repo=acme/otro')).body).toBeNull();
    expect((await send('GET', '/matrices/latest?repo=sin-barra')).status).toBe(400);
  });

  it('escanea de nuevo si cambió la configuración del escaneo', async () => {
    const first = setup();
    await first.build();
    const changed = repo((config) => {
      config.tools['trace_matrix'] = { enabled: true, settings: { ignoreBranches: ['demo*'] } };
    });
    const second = setup({ db: first.db, repo: changed });
    expect((await second.build()).scanId).toBe(2);
  });

  it('un pedido con refresh u otra configuración no se suma a la matriz en curso', async () => {
    let release!: () => void;
    const gate = new Promise<void>((done) => (release = done));
    const jira: WithTaskReader = async () => {
      await gate;
      throw new AppError('JIRA_AUTH', 'x', 502);
    };
    const config = repo();
    const { post, settled } = setup({ jira, repo: config });
    const id = async (body?: object) => (await post(body)).body.matrixId as number;

    const plain = await id();
    const fresh = await id({ refresh: true });
    expect(fresh).not.toBe(plain);
    // Sin `refresh` sirve la que lo tiene: es más nueva.
    expect(await id()).toBe(fresh);
    expect(await id({ refresh: true })).toBe(fresh);
    config.config.jira!.doneStatuses = ['Cerrado'];
    const changed = await id();
    expect(changed).not.toBe(fresh);
    release();
    for (const matrixId of [plain, fresh, changed]) await settled(matrixId);
  });

  it('mientras corre, otro pedido con el mismo alcance devuelve la misma matriz', async () => {
    let release!: () => void;
    const gate = new Promise<void>((done) => (release = done));
    const failure = new AppError('JIRA_AUTH', 'Jira rechazó el token.', 502);
    const { post, settled, app } = setup({
      jira: async () => {
        await gate;
        throw failure;
      },
    });
    const first = await post({ scope: { types: ['bug', 'story'] } });
    const same = await post({ scope: { types: ['story', 'bug'] } });
    const other = await post();
    expect(same.body).toMatchObject({ status: 'running', matrixId: first.body.matrixId });
    expect(other.body.matrixId).not.toBe(first.body.matrixId);
    release();
    await settled(first.body.matrixId as number);
    expect(await settled(other.body.matrixId as number)).toMatchObject({
      status: 'failed',
      error: { code: 'JIRA_AUTH', message: 'Jira rechazó el token.' },
    });
    await app.close();
  });

  it('un error del escaneo deja la matriz fallida con su motivo', async () => {
    const { post, settled, db } = setup({
      repo: repo((config) => {
        config.github.defaultBranch = 'develop';
      }),
    });
    for (let i = 0; i < 2; i += 1) {
      const matrix = await settled((await post()).body.matrixId as number);
      expect(matrix).toMatchObject({ status: 'failed', error: { code: 'BASE_BRANCH_NOT_FOUND' } });
    }
    // Solo se conserva la última fallida.
    expect(db.prepare(`SELECT COUNT(*) AS n FROM tracematrix_matrices`).get()).toEqual({ n: 1 });
  });

  it('un error inesperado se guarda con un mensaje genérico', async () => {
    const { post, settled } = setup({
      jira: async () => {
        throw new TypeError('detalle interno');
      },
    });
    const matrix = await settled((await post()).body.matrixId as number);
    expect(matrix).toMatchObject({ status: 'failed', error: { code: 'MATRIX_FAILED' } });
    expect(JSON.stringify(matrix)).not.toContain('detalle interno');
  });

  it(`guarda la cobertura de cada corrida y el detalle de las últimas ${KEPT_MATRICES}`, async () => {
    const { build, get, db } = setup();
    for (let i = 0; i < KEPT_MATRICES + 2; i += 1) await build();
    expect(
      db
        .prepare(
          `SELECT COUNT(*) AS runs, COUNT(coverage_json) AS coverages,
                  COUNT(findings_json) AS details FROM tracematrix_matrices`,
        )
        .get(),
    ).toEqual({ runs: 7, coverages: 7, details: KEPT_MATRICES });
    expect(await get(1)).toMatchObject({ status: 404, body: { code: 'MATRIX_NOT_FOUND' } });
    expect((await get(3)).status).toBe(200);
    expect(
      db.prepare(`SELECT COUNT(*) AS n FROM tracematrix_rows WHERE matrix_id < 3`).get(),
    ).toEqual({ n: 0 });
  });

  it.each([
    {},
    { repo: 'acme/api', scope: { types: [] } },
    { repo: 'acme/api', scope: { sprintId: '5 OR 1=1' } },
    { repo: 'acme/api', extra: true },
  ])('rechaza un pedido inválido %#', async (body) => {
    const { send } = setup();
    expect((await send('POST', '/matrices', body)).status).toBe(400);
  });

  it('comprueba la configuración antes de empezar', async () => {
    const { post, db } = setup({ repo: repo((config) => void (config.jira = null)) });
    expect(await post()).toMatchObject({ status: 400, body: { code: 'JIRA_NOT_LINKED' } });
    expect(db.prepare(`SELECT COUNT(*) AS n FROM tracematrix_matrices`).get()).toEqual({ n: 0 });
  });
});

describe('GET /matrices/:id', () => {
  it('al arrancar marca como interrumpidas las que quedaron en curso', async () => {
    const db = openDatabase({ path: ':memory:' });
    opened.push(db);
    migrate(db);
    db.prepare(
      `INSERT INTO tracematrix_matrices (repo, scope_json, status, started_at)
       VALUES ('acme/api', '{"types":["story"],"sprintId":null}', 'running', ?)`,
    ).run(NOW.toISOString());
    const { get } = setup({ db });
    expect((await get(1)).body).toMatchObject({
      status: 'failed',
      error: { code: 'MATRIX_INTERRUPTED' },
    });
  });

  it('responde 404 si no existe', async () => {
    const { get } = setup();
    expect(await get(9)).toMatchObject({ status: 404, body: { code: 'MATRIX_NOT_FOUND' } });
  });
});
