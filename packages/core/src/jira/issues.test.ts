import { describe, expect, it, vi } from 'vitest';
import { defaultRepoConfig, defaultJiraConfig, type RepoConfig } from '@atalaya/contracts';
import { AppError } from '../lib/errors.js';
import { createJiraProvider, type JiraFetch } from './client.js';
import { buildJql } from './issues.js';
import { retryAfterMs } from './request.js';

const TOKEN = 'jira_token_SECRETO_DE_PRUEBA_123456';
const BASE = 'https://ejemplo.atlassian.net';
const SPRINT_FIELD = 'customfield_10020';
const POINTS_FIELD = 'customfield_10016';

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });

const sprintFields = json(200, [
  { id: 'summary', name: 'Summary', custom: false },
  {
    id: SPRINT_FIELD,
    name: 'Sprint',
    custom: true,
    schema: { custom: 'com.pyxis.greenhopper.jira:gh-sprint' },
  },
]);

function config(jira: Partial<NonNullable<RepoConfig['jira']>> | null = {}): RepoConfig {
  return { ...defaultRepoConfig(), jira: jira && { ...defaultJiraConfig('DEMO'), ...jira } };
}

function issue(key: string, fields: Record<string, unknown> = {}) {
  return {
    id: key.replace(/\D/g, ''),
    key,
    fields: {
      summary: `Resumen de ${key}`,
      description: null,
      issuetype: { name: 'Story', subtask: false, hierarchyLevel: 0 },
      status: { name: 'To Do', statusCategory: { key: 'new' } },
      assignee: null,
      labels: [],
      parent: null,
      issuelinks: [],
      created: '2026-12-01T10:00:00.000-0300',
      updated: '2026-12-02T11:30:00.000+0000',
      resolutiondate: null,
      ...fields,
    },
  };
}

interface Harness {
  fetchFn: ReturnType<typeof vi.fn<JiraFetch>>;
  sleep: ReturnType<typeof vi.fn<(ms: number) => Promise<void>>>;
  provider: ReturnType<typeof createJiraProvider>;
  searchBodies: () => Record<string, unknown>[];
}

/** `responses` se consumen en orden para `search/jql`; `/field` y el resto tienen respuesta fija. */
function harness(responses: Response[], fields: Response = sprintFields.clone()): Harness {
  const queue = [...responses];
  const fetchFn = vi.fn<JiraFetch>(async (url) => {
    if (url.endsWith('/rest/api/3/field')) return fields.clone();
    const next = queue.shift();
    if (!next) throw new Error(`sin respuesta para ${url}`);
    return next;
  });
  const sleep = vi.fn<(ms: number) => Promise<void>>().mockResolvedValue();
  const provider = createJiraProvider({
    baseUrl: BASE,
    email: 'persona@ejemplo.test',
    apiToken: TOKEN,
    fetchFn,
    sleep,
    maxPages: 3,
  });
  const searchBodies = () =>
    fetchFn.mock.calls
      .filter(([url]) => url.endsWith('/rest/api/3/search/jql'))
      .map(([, init]) => JSON.parse(init.body as string) as Record<string, unknown>);
  return { fetchFn, sleep, provider, searchBodies };
}

async function errorOf(promise: Promise<unknown>): Promise<AppError> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof AppError) return error;
  }
  throw new Error('se esperaba un AppError');
}

const ALL = { scope: 'project' } as const;

describe('searchIssues', () => {
  it('pide solo los campos de la lista, con el campo de sprint y el de puntos', async () => {
    const h = harness([json(200, { issues: [] })]);
    await h.provider.searchIssues(config({ storyPointsField: POINTS_FIELD }), ALL);
    const [body] = h.searchBodies();
    expect(body).toEqual({
      jql: 'project = "DEMO" ORDER BY Rank ASC',
      fields: [
        'summary',
        'description',
        'issuetype',
        'status',
        'assignee',
        'labels',
        'parent',
        'issuelinks',
        'created',
        'updated',
        'resolutiondate',
        SPRINT_FIELD,
        POINTS_FIELD,
      ],
      maxResults: 100,
    });
    const search = h.fetchFn.mock.calls.find(([url]) => url.endsWith('/search/jql'))!;
    expect(search[1].method).toBe('POST');
    expect((search[1].headers as Record<string, string>)['Content-Type']).toBe('application/json');
  });

  it('pagina con nextPageToken hasta que no hay más', async () => {
    const h = harness([
      json(200, { issues: [issue('DEMO-1'), issue('DEMO-2')], nextPageToken: 'p2' }),
      json(200, { issues: [issue('DEMO-3')], nextPageToken: 'p3' }),
      json(200, { issues: [issue('DEMO-4')], isLast: true }),
    ]);
    const result = await h.provider.searchIssues(config(), ALL);
    expect(result.issues.map((i) => i.key)).toEqual(['DEMO-1', 'DEMO-2', 'DEMO-3', 'DEMO-4']);
    const bodies = h.searchBodies();
    expect(bodies.map((b) => b.nextPageToken)).toEqual([undefined, 'p2', 'p3']);
    expect(result.warnings).not.toContain('JIRA_MAX_PAGES_REACHED');
  });

  it('corta en el tope de páginas y lo avisa', async () => {
    const page = (token: string) =>
      json(200, { issues: [issue(`DEMO-${token}`)], nextPageToken: `t${token}` });
    const h = harness([page('1'), page('2'), page('3'), page('4')]);
    const result = await h.provider.searchIssues(config(), ALL);
    expect(result.issues).toHaveLength(3);
    expect(result.warnings).toContain('JIRA_MAX_PAGES_REACHED');
    expect(h.searchBodies()).toHaveLength(3);
  });

  it('respeta maxResults: pide de menos y recorta', async () => {
    const h = harness([
      json(200, {
        issues: [issue('DEMO-1'), issue('DEMO-2'), issue('DEMO-3')],
        nextPageToken: 'x',
      }),
    ]);
    const result = await h.provider.searchIssues(config(), ALL, { maxResults: 2 });
    expect(result.issues.map((i) => i.key)).toEqual(['DEMO-1', 'DEMO-2']);
    expect(h.searchBodies()[0]!.maxResults).toBe(2);
    expect(h.searchBodies()).toHaveLength(1);
  });

  it('sin storyPointsField devuelve points = null y la advertencia', async () => {
    const h = harness([json(200, { issues: [issue('DEMO-1', { [POINTS_FIELD]: 5 })] })]);
    const result = await h.provider.searchIssues(config({ storyPointsField: null }), ALL);
    expect(result.issues[0]!.points).toBeNull();
    expect(result.warnings).toEqual(['STORY_POINTS_FIELD_NOT_CONFIGURED']);
    expect(h.searchBodies()[0]!.fields).not.toContain(POINTS_FIELD);
  });

  it('con storyPointsField lee los puntos y no advierte', async () => {
    const h = harness([
      json(200, {
        issues: [
          issue('DEMO-1', { [POINTS_FIELD]: 3.5 }),
          issue('DEMO-2', { [POINTS_FIELD]: null }),
          issue('DEMO-3', { [POINTS_FIELD]: -1 }),
          issue('DEMO-4', { [POINTS_FIELD]: '5' }),
        ],
      }),
    ]);
    const result = await h.provider.searchIssues(config({ storyPointsField: POINTS_FIELD }), ALL);
    expect(result.issues.map((i) => i.points)).toEqual([3.5, null, null, null]);
    expect(result.warnings).toBeUndefined();
  });

  it('traduce cada campo al modelo neutral', async () => {
    const full = issue('DEMO-7', {
      description: {
        type: 'doc',
        version: 1,
        content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Hola' }] }],
      },
      issuetype: { name: 'Bug', subtask: false, hierarchyLevel: 0 },
      status: { name: 'In Review', statusCategory: { key: 'indeterminate' } },
      assignee: { accountId: 'acc-1', displayName: 'Ana Ejemplo' },
      labels: ['jira', 'api'],
      parent: { key: 'DEMO-1', fields: { issuetype: { name: 'Epic', hierarchyLevel: 1 } } },
      [SPRINT_FIELD]: [{ id: 4, name: 'Sprint 4' }, { id: 5 }, { id: 4 }],
      resolutiondate: '2026-12-03T09:00:00.000-0300',
      issuelinks: [
        { type: { name: 'Blocks' }, outwardIssue: { key: 'DEMO-8' } },
        { type: { name: 'Blocks' }, inwardIssue: { key: 'DEMO-9' } },
        { type: { name: 'Relates' }, outwardIssue: { key: 'DEMO-10' } },
        { type: { name: 'Relates' }, inwardIssue: { key: 'DEMO-11' } },
        { type: { name: 'Duplicate' }, outwardIssue: { key: 'DEMO-12' } },
        { type: { name: 'Duplicate' }, inwardIssue: { key: 'DEMO-13' } },
        { type: { name: 'Cloners' }, outwardIssue: { key: 'DEMO-14' } },
      ],
      [POINTS_FIELD]: 8,
    });
    const h = harness([json(200, { issues: [full] })]);
    const { issues } = await h.provider.searchIssues(
      config({ storyPointsField: POINTS_FIELD }),
      ALL,
    );
    expect(issues[0]).toEqual({
      key: 'DEMO-7',
      id: '7',
      url: `${BASE}/browse/DEMO-7`,
      summary: 'Resumen de DEMO-7',
      description: 'Hola',
      type: 'bug',
      status: { name: 'In Review', category: 'in_progress' },
      points: 8,
      assignee: { id: 'acc-1', name: 'Ana Ejemplo' },
      epicKey: 'DEMO-1',
      parentKey: null,
      labels: ['jira', 'api'],
      sprintIds: ['4', '5'],
      links: [
        { type: 'blocks', key: 'DEMO-8' },
        { type: 'is_blocked_by', key: 'DEMO-9' },
        { type: 'relates', key: 'DEMO-10' },
        { type: 'relates', key: 'DEMO-11' },
        { type: 'duplicates', key: 'DEMO-12' },
        { type: 'is_duplicated_by', key: 'DEMO-13' },
      ],
      createdAt: '2026-12-01T10:00:00.000-03:00',
      updatedAt: '2026-12-02T11:30:00.000+00:00',
      resolvedAt: '2026-12-03T09:00:00.000-03:00',
    });
  });

  it('un issue casi vacío se traduce con valores por defecto', async () => {
    const sparse = {
      id: '9',
      key: 'DEMO-9',
      fields: {
        summary: null,
        description: 'texto plano',
        issuetype: null,
        status: null,
        assignee: { accountId: 'acc-2' },
        labels: null,
        parent: { key: 'DEMO-1' },
        issuelinks: null,
        created: '2026-12-01T10:00:00.000Z',
        updated: '2026-12-01T10:00:00.000Z',
        resolutiondate: null,
        [SPRINT_FIELD]: 'no es una lista',
      },
    };
    const h = harness([json(200, { issues: [sparse] })]);
    const { issues } = await h.provider.searchIssues(config(), ALL);
    expect(issues[0]).toMatchObject({
      summary: '',
      description: 'texto plano',
      type: 'other',
      status: { name: 'Sin estado', category: 'todo' },
      assignee: { id: 'acc-2', name: '' },
      labels: [],
      links: [],
      sprintIds: [],
      parentKey: 'DEMO-1',
      epicKey: null,
    });
  });

  it('descarta los elementos de sprint sin id y los vínculos sin issue', async () => {
    const odd = issue('DEMO-1', {
      [SPRINT_FIELD]: [null, { id: true }, { id: '8' }],
      issuelinks: [{ type: { name: 'Blocks' } }, { type: { name: 'Relates' } }],
    });
    const h = harness([json(200, { issues: [odd] })]);
    const { issues } = await h.provider.searchIssues(config(), ALL);
    expect(issues[0]).toMatchObject({ sprintIds: ['8'], links: [] });
  });

  it('una fecha o una URL inválida es JIRA_UNAVAILABLE', async () => {
    const h = harness([json(200, { issues: [issue('DEMO-1', { created: 'ayer' })] })]);
    expect((await errorOf(h.provider.searchIssues(config(), ALL))).code).toBe('JIRA_UNAVAILABLE');
  });

  it('solo traduce los vínculos del blockLinkType configurado', async () => {
    const linked = issue('DEMO-1', {
      issuelinks: [
        { type: { name: 'Blocks' }, outwardIssue: { key: 'DEMO-2' } },
        { type: { name: 'Depends' }, outwardIssue: { key: 'DEMO-3' } },
      ],
    });
    const h = harness([json(200, { issues: [linked] })]);
    const { issues } = await h.provider.searchIssues(config({ blockLinkType: 'Depends' }), ALL);
    expect(issues[0]!.links).toEqual([{ type: 'blocks', key: 'DEMO-3' }]);
  });

  it.each([
    ['new', 'To Do', 'todo'],
    ['indeterminate', 'Doing', 'in_progress'],
    ['done', 'Done', 'done'],
    ['rara', 'Otro', 'todo'],
  ])('la categoría %s es %s → %s', async (key, name, category) => {
    const h = harness([
      json(200, { issues: [issue('DEMO-1', { status: { name, statusCategory: { key } } })] }),
    ]);
    const { issues } = await h.provider.searchIssues(config(), ALL);
    expect(issues[0]!.status).toEqual({ name, category });
  });

  it('un estado de doneStatuses cuenta como terminado aunque su categoría no lo sea', async () => {
    const h = harness([
      json(200, {
        issues: [
          issue('DEMO-1', { status: { name: 'Listo', statusCategory: { key: 'indeterminate' } } }),
        ],
      }),
    ]);
    const { issues } = await h.provider.searchIssues(config({ doneStatuses: ['Listo'] }), ALL);
    expect(issues[0]!.status.category).toBe('done');
  });

  it.each([
    [{ name: 'Task', subtask: false }, 'task'],
    [{ name: 'Historia', subtask: false }, 'story'],
    [{ name: 'Epic', subtask: false, hierarchyLevel: 1 }, 'epic'],
    [{ name: 'Sub-task', subtask: true }, 'subtask'],
    [{ name: 'Spike', subtask: false }, 'other'],
  ])('traduce el tipo %j como %s', async (issuetype, expected) => {
    const h = harness([json(200, { issues: [issue('DEMO-1', { issuetype })] })]);
    const { issues } = await h.provider.searchIssues(config(), ALL);
    expect(issues[0]!.type).toBe(expected);
  });

  it('un padre que no es épica va en parentKey y no en epicKey', async () => {
    const child = issue('DEMO-2', {
      parent: { key: 'DEMO-1', fields: { issuetype: { name: 'Story', hierarchyLevel: 0 } } },
    });
    const h = harness([json(200, { issues: [child] })]);
    const { issues } = await h.provider.searchIssues(config(), ALL);
    expect(issues[0]).toMatchObject({ epicKey: null, parentKey: 'DEMO-1' });
  });

  it('sin campo de sprint en la instancia, sprintIds queda vacío y no se pide', async () => {
    const h = harness([json(200, { issues: [issue('DEMO-1')] })], json(200, []));
    const { issues } = await h.provider.searchIssues(config(), ALL);
    expect(issues[0]!.sprintIds).toEqual([]);
    expect(h.searchBodies()[0]!.fields).not.toContain(SPRINT_FIELD);
  });

  it('busca el campo de sprint una sola vez', async () => {
    const h = harness([json(200, { issues: [] }), json(200, { issues: [] })]);
    await h.provider.searchIssues(config(), ALL);
    await h.provider.searchIssues(config(), ALL);
    const fieldCalls = h.fetchFn.mock.calls.filter(([url]) => url.endsWith('/field'));
    expect(fieldCalls).toHaveLength(1);
  });

  it('el campo de sprint también reintenta el 429', async () => {
    const fields = [json(429, {}, { 'retry-after': '3' }), sprintFields.clone()];
    const h = harness([json(200, { issues: [] })]);
    h.fetchFn.mockImplementation(async (url) =>
      url.endsWith('/field') ? fields.shift()! : json(200, { issues: [] }),
    );
    await h.provider.searchIssues(config(), ALL);
    expect(h.sleep).toHaveBeenCalledWith(3000);
  });

  it('un 403 al leer los campos es JIRA_FORBIDDEN y se vuelve a intentar después', async () => {
    const h = harness([json(200, { issues: [] })]);
    const fields = [json(403, {}), sprintFields.clone()];
    h.fetchFn.mockImplementation(async (url) =>
      url.endsWith('/field') ? fields.shift()! : json(200, { issues: [] }),
    );
    expect((await errorOf(h.provider.searchIssues(config(), ALL))).code).toBe('JIRA_FORBIDDEN');
    await expect(h.provider.searchIssues(config(), ALL)).resolves.toMatchObject({ issues: [] });
    expect(h.searchBodies()).toHaveLength(1);
  });

  it('unos campos con forma inesperada son JIRA_UNAVAILABLE', async () => {
    const h = harness([], json(200, { no: 'es una lista' }));
    expect((await errorOf(h.provider.searchIssues(config(), ALL))).code).toBe('JIRA_UNAVAILABLE');
    const broken = harness([], new Response('no es json', { status: 200 }));
    expect((await errorOf(broken.provider.searchIssues(config(), ALL))).code).toBe(
      'JIRA_UNAVAILABLE',
    );
  });

  it('una respuesta con forma inesperada es JIRA_UNAVAILABLE', async () => {
    const h = harness([json(200, { issues: [{ id: 1 }] })]);
    const error = await errorOf(h.provider.searchIssues(config(), ALL));
    expect(error.code).toBe('JIRA_UNAVAILABLE');
    const bad = harness([json(200, { nada: true })]);
    expect((await errorOf(bad.provider.searchIssues(config(), ALL))).code).toBe('JIRA_UNAVAILABLE');
  });

  it('un repositorio sin Jira vinculado es JIRA_NOT_LINKED', async () => {
    const h = harness([]);
    const error = await errorOf(h.provider.searchIssues(config(null), ALL));
    expect(error.code).toBe('JIRA_NOT_LINKED');
    expect(h.fetchFn).not.toHaveBeenCalled();
  });
});

describe('getIssue', () => {
  it('pide un issue con solo los campos de la lista y lo traduce', async () => {
    const h = harness([json(200, issue('DEMO-5'))]);
    const result = await h.provider.getIssue(config(), 'DEMO-5');
    expect(result.key).toBe('DEMO-5');
    const [url] = h.fetchFn.mock.calls.find(([u]) => u.includes('/issue/'))!;
    const parsed = new URL(url);
    expect(parsed.pathname).toBe('/rest/api/3/issue/DEMO-5');
    expect(parsed.searchParams.get('fields')).toContain(`resolutiondate,${SPRINT_FIELD}`);
  });

  it('un 404 es JIRA_ISSUE_NOT_FOUND', async () => {
    const h = harness([json(404, { errorMessages: ['no existe'] })]);
    const error = await errorOf(h.provider.getIssue(config(), 'DEMO-5'));
    expect(error).toMatchObject({ code: 'JIRA_ISSUE_NOT_FOUND', status: 404 });
  });

  it('un issue de otro proyecto no llega a Jira', async () => {
    const h = harness([]);
    const error = await errorOf(h.provider.getIssue(config(), 'OTRO-5'));
    expect(error.code).toBe('JIRA_ISSUE_NOT_FOUND');
    expect(h.fetchFn).not.toHaveBeenCalled();
  });

  it('una clave mal formada no llega a Jira', async () => {
    const h = harness([]);
    const error = await errorOf(h.provider.getIssue(config(), '../project/DEMO'));
    expect(error.code).toBe('JIRA_ISSUE_NOT_FOUND');
    expect(h.fetchFn).not.toHaveBeenCalled();
  });
});

describe('errores y reintentos', () => {
  it.each([
    [401, 'JIRA_AUTH'],
    [403, 'JIRA_FORBIDDEN'],
    [500, 'JIRA_UNAVAILABLE'],
    [503, 'JIRA_UNAVAILABLE'],
  ])('un %i es %s', async (status, code) => {
    const h = harness([json(status, { errorMessages: ['detalle'] })]);
    expect((await errorOf(h.provider.searchIssues(config(), ALL))).code).toBe(code);
  });

  it('un 400 es JIRA_QUERY_INVALID con el mensaje de Jira, acotado', async () => {
    const message = `Error en la consulta ${'x'.repeat(500)}`;
    const h = harness([json(400, { errorMessages: [message], errors: { jql: 'campo raro' } })]);
    const error = await errorOf(h.provider.searchIssues(config(), ALL));
    expect(error).toMatchObject({ code: 'JIRA_QUERY_INVALID', status: 400 });
    expect(error.message).toContain('Error en la consulta');
    expect(error.message.length).toBeLessThan(400);
  });

  it('un 400 sin cuerpo legible igual es JIRA_QUERY_INVALID', async () => {
    const h = harness([new Response('no es json', { status: 400 })]);
    expect((await errorOf(h.provider.searchIssues(config(), ALL))).code).toBe('JIRA_QUERY_INVALID');
  });

  it('una falla de red es JIRA_UNAVAILABLE', async () => {
    const h = harness([]);
    h.fetchFn.mockRejectedValue(new Error(`fallo con ${TOKEN}`));
    const error = await errorOf(h.provider.searchIssues(config(), ALL));
    expect(error.code).toBe('JIRA_UNAVAILABLE');
    expect(error.message).not.toContain(TOKEN);
  });

  it('un 429 espera lo que dice Retry-After y reintenta', async () => {
    const h = harness([
      json(429, {}, { 'retry-after': '7' }),
      json(429, {}, { 'retry-after': '2' }),
      json(200, { issues: [issue('DEMO-1')] }),
    ]);
    const result = await h.provider.searchIssues(config(), ALL);
    expect(result.issues).toHaveLength(1);
    expect(h.sleep.mock.calls.map(([ms]) => ms)).toEqual([7000, 2000]);
    expect(h.searchBodies()).toHaveLength(3);
  });

  it('sin Retry-After la espera crece de forma exponencial', async () => {
    const h = harness([json(429, {}), json(429, {}), json(429, {}), json(200, { issues: [] })]);
    await h.provider.searchIssues(config(), ALL);
    expect(h.sleep.mock.calls.map(([ms]) => ms)).toEqual([1000, 2000, 4000]);
  });

  it('tras tres reintentos fallidos deja de insistir', async () => {
    const h = harness([json(429, {}), json(429, {}), json(429, {}), json(429, {}), json(200, {})]);
    const error = await errorOf(h.provider.searchIssues(config(), ALL));
    expect(error.code).toBe('JIRA_UNAVAILABLE');
    expect(h.searchBodies()).toHaveLength(4);
    expect(h.sleep).toHaveBeenCalledTimes(3);
  });

  it('también reintenta el 429 de getIssue', async () => {
    const h = harness([json(429, {}, { 'retry-after': '1' }), json(200, issue('DEMO-5'))]);
    await expect(h.provider.getIssue(config(), 'DEMO-5')).resolves.toMatchObject({ key: 'DEMO-5' });
    expect(h.sleep).toHaveBeenCalledWith(1000);
  });

  it('con el reloj falso espera de verdad lo indicado', async () => {
    vi.useFakeTimers();
    try {
      const responses = [json(429, {}, { 'retry-after': '5' }), json(200, { issues: [] })];
      const fetchFn = vi.fn<JiraFetch>(async (url) =>
        url.endsWith('/field') ? sprintFields.clone() : responses.shift()!,
      );
      const provider = createJiraProvider({
        baseUrl: BASE,
        email: 'persona@ejemplo.test',
        apiToken: TOKEN,
        fetchFn,
      });
      let done = false;
      const pending = provider.searchIssues(config(), ALL).then(() => (done = true));
      await vi.advanceTimersByTimeAsync(4999);
      expect(done).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      await pending;
      expect(done).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('ningún error lleva credenciales ni la URL con parámetros', async () => {
    for (const status of [400, 401, 403, 404, 429, 500]) {
      const h = harness([
        json(status, { errorMessages: ['x'] }),
        json(status, {}),
        json(status, {}),
      ]);
      h.fetchFn.mockImplementation(async (url) =>
        url.endsWith('/field') ? sprintFields.clone() : json(status, { errorMessages: ['x'] }),
      );
      for (const call of [
        () => h.provider.searchIssues(config(), ALL),
        () => h.provider.getIssue(config(), 'DEMO-1'),
      ]) {
        const { message } = await errorOf(call());
        expect(message).not.toContain(TOKEN);
        expect(message).not.toContain('persona@ejemplo.test');
        expect(message).not.toContain('atlassian.net');
        expect(message).not.toContain('fields=');
      }
    }
  });
});

describe('buildJql', () => {
  it.each([
    [{ scope: 'project' }, 'project = "DEMO" ORDER BY Rank ASC'],
    [
      { scope: 'backlog' },
      'project = "DEMO" AND statusCategory != Done AND (sprint is EMPTY OR sprint not in openSprints()) ORDER BY Rank ASC',
    ],
    [{ scope: 'sprint', sprintId: '42' }, 'project = "DEMO" AND sprint = 42 ORDER BY Rank ASC'],
    [
      { scope: 'keys', keys: ['DEMO-1', 'DEMO-2'] },
      'project = "DEMO" AND key in (DEMO-1, DEMO-2) ORDER BY Rank ASC',
    ],
    [{ scope: 'project', text: 'login' }, 'project = "DEMO" AND text ~ "login" ORDER BY Rank ASC'],
  ] as const)('traduce %j', (query, jql) => {
    expect(buildJql('DEMO', query as never)).toBe(jql);
  });

  it('escapa las comillas y las barras del texto, sin permitir inyectar JQL', () => {
    const jql = buildJql('DEMO', { scope: 'project', text: 'a" OR project = X \\' });
    expect(jql).toBe('project = "DEMO" AND text ~ "a\\" OR project = X \\\\" ORDER BY Rank ASC');
  });

  it.each([
    { scope: 'sprint', sprintId: '1 OR 1=1' },
    { scope: 'sprint', sprintId: '0' },
    { scope: 'keys', keys: ['DEMO-1) OR (project = X'] },
    { scope: 'keys', keys: ['demo-1'] },
  ] as const)('rechaza un valor que no es válido: %j', (query) => {
    const run = () => buildJql('DEMO', query as never);
    expect(run).toThrow(AppError);
    expect(run).toThrow(/no es válid/);
  });
});

describe('retryAfterMs', () => {
  it('lee segundos y fechas, con tope, y descarta lo que no sirve', () => {
    expect(retryAfterMs('3')).toBe(3000);
    expect(retryAfterMs('9999')).toBe(60_000);
    expect(retryAfterMs(null)).toBeNull();
    expect(retryAfterMs('pronto')).toBeNull();
    const now = Date.parse('2026-12-06T10:00:00Z');
    expect(retryAfterMs('Sun, 06 Dec 2026 10:00:05 GMT', now)).toBe(5000);
    expect(retryAfterMs('Sun, 06 Dec 2026 09:00:00 GMT', now)).toBe(0);
  });
});
