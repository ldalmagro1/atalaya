import { afterEach, describe, expect, it } from 'vitest';
import {
  defaultRepoConfig,
  JiraConfig,
  MCP_ACCESS_VALUES,
  serviceMcpSchema,
  SprintMapIssueList,
  SprintSummaryLatest,
  type Repo,
} from '@atalaya/contracts';
import { INTERNAL_TOKEN_HEADER, openDatabase, type Db } from '@atalaya/core';
import { buildApp } from './app.js';
import { migrate } from './db.js';
import { createGatewayClient } from './gateway-client.js';
import { createJiraAccess } from './jira.js';
import { SnapshotStore } from './snapshots.js';
import { SummaryStore } from './summaries/store.js';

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
  const call = async (name: string, args: Record<string, unknown>) => {
    const response = await app.inject({
      method: 'POST',
      url: `/internal/mcp/tools/${name}`,
      headers: { [INTERNAL_TOKEN_HEADER]: TOKEN },
      payload: { arguments: args },
    });
    return { status: response.statusCode, body: response.json() };
  };
  return { app, db, get, call, calls, logs };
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

const status = (name: string, key: 'new' | 'indeterminate' | 'done') => ({
  status: { name, statusCategory: { key } },
});
const person = (name: string) => ({ assignee: { accountId: name, displayName: name } });

/** DEMO-1 (terminada) bloquea a tres historias en curso o pendientes. */
const SUMMARY_SPRINT = () => [
  raw(
    'DEMO-1',
    ['DEMO-2', 'DEMO-3', 'DEMO-4'].map((key) => blocks('outwardIssue', key)),
    {
      ...status('Done', 'done'),
      ...person('Ana Pérez'),
    },
  ),
  raw('DEMO-2', [blocks('inwardIssue', 'DEMO-1')], status('In Progress', 'indeterminate')),
  raw('DEMO-3', [blocks('inwardIssue', 'DEMO-1')]),
  raw('DEMO-4', [blocks('inwardIssue', 'DEMO-1')]),
];

const SUMMARY = {
  repo: 'ejemplo/repo',
  sprintId: '7',
  reportedModel: 'modelo-de-prueba',
  summary: 'El sprint entrega el mapa; DEMO-1 abre el camino.',
  risks: [
    {
      title: 'Cuello de botella',
      detail: 'Tres historias esperan a DEMO-1.',
      issueKeys: ['DEMO-1', 'DEMO-2'],
    },
  ],
  suggestions: [{ title: 'Repartir', detail: 'Separar DEMO-4.', issueKeys: ['DEMO-4'] }],
};

describe('resumen del sprint vía MCP', () => {
  function summarySetup() {
    const world: World = { sprint: SUMMARY_SPRINT() };
    return { world, ...setup(world) };
  }

  it('solo declara herramientas de lectura o de borrador, y el prompt', async () => {
    const { get } = setup();
    const declared = serviceMcpSchema.parse((await get('/internal/mcp')).body);
    expect(declared.tools.map((tool) => [tool.name, tool.access])).toEqual([
      ['get_sprint_state', 'read'],
      ['submit_sprint_summary', 'draft'],
    ]);
    for (const tool of declared.tools) expect(MCP_ACCESS_VALUES).toContain(tool.access);
    expect(declared.prompts.map((prompt) => prompt.name)).toEqual(['summarize_sprint']);
    expect(declared.prompts[0]!.text).toMatch(/no hable de qué se terminó/i);
  });

  it('get_sprint_state no trae avance ni estados y declara lo de Jira como no confiable', async () => {
    const { call } = summarySetup();
    const { status: code, body } = await call('get_sprint_state', { repo: 'ejemplo/repo' });
    expect(code).toBe(200);
    const text = body.result as string;
    expect(text).toContain('DATO NO CONFIABLE');
    expect(text).toContain('<sprint_content>');
    for (const word of ['Done', 'In Progress', 'To Do', 'termin', 'avance', 'en curso']) {
      expect(text).not.toContain(word);
    }
    // Calculado como si nada hubiera empezado: DEMO-1, ya terminada, sigue siendo el cuello.
    expect(text).toContain('De la historia DEMO-1 dependen 3 historias: DEMO-2, DEMO-3, DEMO-4');
    expect(text).toContain('responsable: Ana Pérez');
  });

  it('submit_sprint_summary guarda el resumen con el conjunto de historias', async () => {
    const { call, db } = summarySetup();
    await call('get_sprint_state', { repo: 'ejemplo/repo' });
    const { status: code, body } = await call('submit_sprint_summary', SUMMARY);
    expect(code).toBe(200);
    expect(body.result).toMatchObject({ sprintId: '7', issueCount: 4 });
    const saved = new SummaryStore(db).latest('Ejemplo/Repo', '7');
    expect(saved).toMatchObject({
      id: body.result.summaryId,
      repo: 'ejemplo/repo',
      sprintName: 'Sprint 7',
      reportedModel: 'modelo-de-prueba',
      summary: SUMMARY.summary,
      risks: SUMMARY.risks,
      suggestions: SUMMARY.suggestions,
    });
    expect(saved!.issues).toEqual(
      ['DEMO-1', 'DEMO-2', 'DEMO-3', 'DEMO-4'].map((key) => ({ key, title: `Historia ${key}` })),
    );
  });

  it('un resumen nuevo reemplaza al anterior como último', async () => {
    const { call, db } = summarySetup();
    await call('get_sprint_state', { repo: 'ejemplo/repo' });
    await call('submit_sprint_summary', SUMMARY);
    await call('submit_sprint_summary', { ...SUMMARY, summary: 'Segundo resumen.' });
    expect(new SummaryStore(db).latest('ejemplo/repo', '7')?.summary).toBe('Segundo resumen.');
  });

  it('una entrada inválida devuelve el detalle de zod y no guarda nada', async () => {
    const { call, db } = summarySetup();
    await call('get_sprint_state', { repo: 'ejemplo/repo' });
    const { status: code, body } = await call('submit_sprint_summary', {
      ...SUMMARY,
      summary: '',
      risks: [{ title: 'Sin detalle', issueKeys: [] }],
    });
    expect([code, body.code]).toEqual([400, 'VALIDATION_ERROR']);
    expect(body.message).toMatch(/^VALIDATION_ERROR: /);
    expect(body.message).toContain('summary:');
    expect(body.message).toContain('risks.0.detail:');
    expect(new SummaryStore(db).latest('ejemplo/repo', '7')).toBeNull();
  });

  it('rechaza claves que no están en el sprint y dice cuáles', async () => {
    const { call, db } = summarySetup();
    await call('get_sprint_state', { repo: 'ejemplo/repo' });
    const { status: code, body } = await call('submit_sprint_summary', {
      ...SUMMARY,
      suggestions: [{ title: 'Inventada', detail: 'x', issueKeys: ['DEMO-4', 'DEMO-99'] }],
    });
    expect([code, body.code]).toEqual([400, 'UNKNOWN_ISSUE_KEYS']);
    expect(body.message).toContain('suggestions.0 («Inventada»): DEMO-99');
    expect(body.message).not.toContain('DEMO-4;');
    expect(body.message).toContain('No se guardó nada');
    expect(new SummaryStore(db).latest('ejemplo/repo', '7')).toBeNull();
  });

  it('sin leer antes el sprint pide llamar a get_sprint_state', async () => {
    const { call } = summarySetup();
    const { status: code, body } = await call('submit_sprint_summary', SUMMARY);
    expect([code, body.code]).toEqual([409, 'SPRINT_STATE_NOT_READ']);
    expect(body.message).toContain('get_sprint_state');
  });

  it('guarda las historias que leyó get_sprint_state aunque la web recargue el mapa', async () => {
    const context = summarySetup();
    await context.call('get_sprint_state', { repo: 'ejemplo/repo' });
    context.world.sprint = [
      ...SUMMARY_SPRINT().filter((issue) => issue.key !== 'DEMO-4'),
      raw('DEMO-5'),
    ];
    await context.get('/maps?repo=ejemplo/repo&refresh=true');
    // DEMO-4 se quitó de Jira, pero Claude la leyó: se acepta y queda en el conjunto.
    expect((await context.call('submit_sprint_summary', SUMMARY)).status).toBe(200);
    expect(
      new SummaryStore(context.db).latest('ejemplo/repo', '7')?.issues.map((issue) => issue.key),
    ).toEqual(['DEMO-1', 'DEMO-2', 'DEMO-3', 'DEMO-4']);
    const { body } = await context.get('/summaries/latest?repo=ejemplo/repo&sprint=7');
    expect(body).toMatchObject({
      changed: true,
      added: [{ key: 'DEMO-5' }],
      removed: [{ key: 'DEMO-4' }],
    });
  });

  it('abrir el mapa en la web no reemplaza la llamada a get_sprint_state', async () => {
    const { call, get } = summarySetup();
    await get('/maps?repo=ejemplo/repo');
    const { status: code, body } = await call('submit_sprint_summary', SUMMARY);
    expect([code, body.code]).toEqual([409, 'SPRINT_STATE_NOT_READ']);
  });

  it('acepta las claves de épica que muestra get_sprint_state', async () => {
    const { call } = setup();
    const { body: state } = await call('get_sprint_state', { repo: 'ejemplo/repo' });
    expect(state.result).toContain('épica: DEMO-50');
    const { status: code } = await call('submit_sprint_summary', {
      ...SUMMARY,
      risks: [
        { title: 'Épica', detail: 'Todo cuelga de la épica.', issueKeys: ['DEMO-50', 'DEMO-9'] },
      ],
      suggestions: [],
    });
    expect(code).toBe(200);
  });

  it('get_sprint_state avisa, fuera del contenido de Jira, que la lectura está incompleta', async () => {
    const { call } = setup({ hidden: 'DEMO-9' });
    const text = (await call('get_sprint_state', { repo: 'ejemplo/repo' })).body.result as string;
    const notice = text.indexOf('Aviso: Jira no dejó leer algunas historias');
    expect(notice).toBeGreaterThanOrEqual(0);
    expect(notice).toBeLessThan(text.indexOf('<sprint_content>'));
    expect(text).not.toContain('BLOCKER_STATUS_UNKNOWN');
  });

  it('get_sprint_state valida su entrada', async () => {
    const { call } = summarySetup();
    const { status: code, body } = await call('get_sprint_state', { repo: 'sin-barra' });
    expect([code, body.code]).toEqual([400, 'VALIDATION_ERROR']);
  });
});

describe('último resumen', () => {
  function summarySetup() {
    const world: World = { sprint: SUMMARY_SPRINT() };
    return { world, ...setup(world) };
  }

  async function summarize(context: ReturnType<typeof summarySetup>) {
    await context.call('get_sprint_state', { repo: 'ejemplo/repo' });
    await context.call('submit_sprint_summary', SUMMARY);
  }

  const latest = async (context: ReturnType<typeof summarySetup>, query = 'sprint=7') => {
    const { status: code, body } = await context.get(
      `/summaries/latest?repo=ejemplo/repo&${query}`,
    );
    expect(code).toBe(200);
    return SprintSummaryLatest.parse(body);
  };

  it('sin resumen responde vacío', async () => {
    const context = summarySetup();
    expect(await latest(context)).toEqual({
      summary: null,
      changed: false,
      added: [],
      removed: [],
    });
  });

  it('devuelve el último resumen sin cambios, también con el sprint activo', async () => {
    const context = summarySetup();
    await summarize(context);
    const result = await latest(context, 'sprint=active');
    expect(result).toMatchObject({ changed: false, added: [], removed: [] });
    expect(result.summary).toMatchObject({ summary: SUMMARY.summary, sprintId: '7' });
  });

  it('estado, puntos o responsable distintos no cambian el sprint', async () => {
    const context = summarySetup();
    await summarize(context);
    context.world.sprint = SUMMARY_SPRINT().map((issue) => ({
      ...issue,
      fields: {
        ...issue.fields,
        ...status('Done', 'done'),
        ...person('Otra Persona'),
        customfield_1: 8,
      },
    }));
    await context.get('/maps?repo=ejemplo/repo&refresh=true');
    expect(await latest(context)).toMatchObject({ changed: false, added: [], removed: [] });
  });

  it('informa las historias agregadas y quitadas', async () => {
    const context = summarySetup();
    await summarize(context);
    context.world.sprint = [
      ...SUMMARY_SPRINT().filter((issue) => issue.key !== 'DEMO-4'),
      raw('DEMO-5'),
    ];
    await context.get('/maps?repo=ejemplo/repo&refresh=true');
    const result = await latest(context);
    expect(result).toMatchObject({
      changed: true,
      added: [{ key: 'DEMO-5', title: 'Historia DEMO-5' }],
      removed: [{ key: 'DEMO-4', title: 'Historia DEMO-4' }],
    });
  });

  it('sin instantánea lee el mapa para comparar y la guarda', async () => {
    const context = summarySetup();
    await summarize(context);
    context.db.prepare('DELETE FROM sprintmap_snapshots').run();
    expect(await latest(context)).toMatchObject({ changed: false, added: [], removed: [] });
    expect(new SnapshotStore(context.db).read('ejemplo/repo', '7')).not.toBeNull();
  });

  it.each(['sprint=x', 'otro=1'])('rechaza %s', async (query) => {
    const { get } = summarySetup();
    expect((await get(`/summaries/latest?repo=ejemplo/repo&${query}`)).status).toBe(400);
  });
});
