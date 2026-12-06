import { describe, expect, it, vi } from 'vitest';
import { defaultJiraConfig, defaultRepoConfig, type RepoConfig } from '@atalaya/contracts';
import { AppError } from '../lib/errors.js';
import { createJiraProvider, type JiraFetch } from './client.js';

const BASE = 'https://ejemplo.atlassian.net';
const SPRINT_FIELD = 'customfield_10020';
const POINTS_FIELD = 'customfield_10016';

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });

function config(jira: Record<string, unknown> | null = {}): RepoConfig {
  return {
    ...defaultRepoConfig(),
    jira: jira && {
      ...defaultJiraConfig('DEMO'),
      boardId: '1',
      storyPointsField: POINTS_FIELD,
      ...jira,
    },
  };
}

const rawSprint = (id: number, state: string, extra: Record<string, unknown> = {}) => ({
  id,
  name: `Sprint ${id}`,
  state,
  originBoardId: 1,
  ...extra,
});

function rawIssue(key: string, sprintIds: number[], fields: Record<string, unknown> = {}) {
  return {
    id: key.replace(/\D/g, ''),
    key,
    fields: {
      summary: key,
      description: null,
      issuetype: { name: 'Story', subtask: false, hierarchyLevel: 0 },
      status: { name: 'Done', statusCategory: { key: 'done' } },
      labels: [],
      issuelinks: [],
      created: '2026-10-01T10:00:00.000+0000',
      updated: '2026-11-12T10:00:00.000+0000',
      resolutiondate: '2026-11-12T10:00:00.000+0000',
      [SPRINT_FIELD]: sprintIds.map((id) => ({ id })),
      [POINTS_FIELD]: 5,
      ...fields,
    },
  };
}

const fieldsResponse = () =>
  json(200, [
    {
      id: SPRINT_FIELD,
      name: 'Sprint',
      custom: true,
      schema: { custom: 'com.pyxis.greenhopper.jira:gh-sprint' },
    },
  ]);
const statusesResponse = () =>
  json(200, [
    {
      statuses: [
        { name: 'To Do', statusCategory: { key: 'new' } },
        { name: 'Done', statusCategory: { key: 'done' } },
      ],
    },
  ]);

type Route = (url: string, init: RequestInit) => Response | undefined;

function harness(routes: Route[]) {
  const fetchFn = vi.fn<JiraFetch>(async (url, init) => {
    for (const route of routes) {
      const response = route(url, init);
      if (response) return response;
    }
    throw new Error(`sin respuesta para ${url}`);
  });
  const provider = createJiraProvider({
    baseUrl: BASE,
    email: 'persona@ejemplo.test',
    apiToken: 'jira_token_SECRETO_DE_PRUEBA_123456',
    fetchFn,
    sleep: async () => undefined,
  });
  return { fetchFn, provider };
}

async function errorOf(promise: Promise<unknown>): Promise<AppError> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof AppError) return error;
  }
  throw new Error('se esperaba un AppError');
}

const on =
  (needle: string, make: (url: string, init: RequestInit) => Response): Route =>
  (url, init) =>
    url.includes(needle) ? make(url, init) : undefined;

describe('listBoards', () => {
  it('devuelve los tableros del proyecto, paginados', async () => {
    const pages = [
      { isLast: false, values: [{ id: 1, name: 'Tablero 1', type: 'scrum' }] },
      { isLast: true, values: [{ id: 2, name: 'Tablero 2', type: 'kanban' }] },
    ];
    const h = harness([on('/rest/agile/1.0/board?', () => json(200, pages.shift()))]);
    const boards = await h.provider.listBoards(config());
    expect(boards).toEqual([
      { id: '1', name: 'Tablero 1', type: 'scrum' },
      { id: '2', name: 'Tablero 2', type: 'kanban' },
    ]);
    expect(h.fetchFn.mock.calls[0]![0]).toContain('projectKeyOrId=DEMO');
    expect(h.fetchFn.mock.calls[1]![0]).toContain('startAt=1');
  });
});

describe('listSprints', () => {
  it('lee los sprints del tablero configurado con startAt hasta isLast', async () => {
    const pages = [
      {
        isLast: false,
        values: [
          rawSprint(1, 'closed', {
            goal: 'Meta',
            startDate: '2026-10-01T12:00:00.000Z',
            endDate: '2026-10-15T12:00:00.000Z',
            completeDate: '2026-10-15T13:00:00.000Z',
          }),
        ],
      },
      { isLast: true, values: [rawSprint(2, 'future', { goal: '' })] },
    ];
    const h = harness([on('/board/1/sprint', () => json(200, pages.shift()))]);
    const sprints = await h.provider.listSprints(config());
    expect(sprints).toEqual([
      {
        id: '1',
        boardId: '1',
        name: 'Sprint 1',
        state: 'closed',
        goal: 'Meta',
        startDate: '2026-10-01T12:00:00.000Z',
        endDate: '2026-10-15T12:00:00.000Z',
        completeDate: '2026-10-15T13:00:00.000Z',
      },
      {
        id: '2',
        boardId: '1',
        name: 'Sprint 2',
        state: 'future',
        goal: null,
        startDate: null,
        endDate: null,
        completeDate: null,
      },
    ]);
    const urls = h.fetchFn.mock.calls.map(([url]) => url);
    expect(urls[0]).toContain('/rest/agile/1.0/board/1/sprint?startAt=0&maxResults=50');
    expect(urls[1]).toContain('startAt=1');
  });

  it('filtra por estado', async () => {
    const h = harness([on('/sprint', () => json(200, { isLast: true, values: [] }))]);
    await h.provider.listSprints(config(), { state: 'active' });
    expect(h.fetchFn.mock.calls[0]![0]).toContain('state=active');
  });

  it.each([403, 404])(
    'un tablero borrado o sin permiso (%i) responde JIRA_BOARD_NOT_FOUND',
    async (status) => {
      const h = harness([on('/sprint', () => json(status, {}))]);
      const error = await errorOf(h.provider.listSprints(config()));
      expect(error).toMatchObject({ code: 'JIRA_BOARD_NOT_FOUND', status: 404 });
      expect(error.message).not.toContain('proyecto');
    },
  );

  it('un tablero kanban responde JIRA_BOARD_NO_SPRINTS', async () => {
    const h = harness([
      on('/sprint', () => json(400, { errorMessages: ['The board does not support sprints'] })),
    ]);
    const error = await errorOf(h.provider.listSprints(config()));
    expect(error).toMatchObject({ code: 'JIRA_BOARD_NO_SPRINTS', status: 400 });
  });

  it('traduce los errores de la API sin copiar credenciales', async () => {
    const h = harness([on('/sprint', () => json(401, {}))]);
    expect(await errorOf(h.provider.listSprints(config()))).toMatchObject({ code: 'JIRA_AUTH' });
  });

  it('rechaza una respuesta con forma inesperada', async () => {
    const h = harness([on('/sprint', () => json(200, { values: [{ id: 'x' }] }))]);
    expect(await errorOf(h.provider.listSprints(config()))).toMatchObject({
      code: 'JIRA_UNAVAILABLE',
    });
  });
});

describe('sin boardId configurado', () => {
  it.each([
    [
      'listSprints',
      (p: ReturnType<typeof harness>['provider']) => p.listSprints(config({ boardId: null })),
    ],
    [
      'getSprintHistory',
      (p: ReturnType<typeof harness>['provider']) => p.getSprintHistory(config({ boardId: null })),
    ],
  ])('%s responde JIRA_BOARD_NOT_CONFIGURED sin llamar a Jira', async (_name, call) => {
    const h = harness([]);
    expect(await errorOf(call(h.provider))).toMatchObject({
      code: 'JIRA_BOARD_NOT_CONFIGURED',
      status: 400,
    });
    expect(h.fetchFn).not.toHaveBeenCalled();
  });

  it('sin proyecto de Jira vinculado responde JIRA_NOT_LINKED', async () => {
    const h = harness([]);
    expect(await errorOf(h.provider.listSprints(config(null)))).toMatchObject({
      code: 'JIRA_NOT_LINKED',
    });
  });
});

describe('getSprintIssues', () => {
  it('busca los issues del sprint y los devuelve en el modelo neutral', async () => {
    const h = harness([
      on('/rest/api/3/field', fieldsResponse),
      on('/search/jql', () => json(200, { issues: [rawIssue('DEMO-1', [3, 4])], isLast: true })),
    ]);
    const issues = await h.provider.getSprintIssues(config(), '4');
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({ key: 'DEMO-1', points: 5, sprintIds: ['3', '4'] });
    const search = h.fetchFn.mock.calls.find(([url]) => url.endsWith('/search/jql'))!;
    expect(JSON.parse(search[1].body as string).jql).toBe(
      'project = "DEMO" AND sprint = 4 ORDER BY Rank ASC',
    );
  });

  it('rechaza un id de sprint que no es numérico antes de llamar a Jira', async () => {
    const h = harness([on('/rest/api/3/field', fieldsResponse)]);
    const error = await errorOf(h.provider.getSprintIssues(config(), '4 OR project = X'));
    expect(error).toMatchObject({ code: 'JIRA_QUERY_INVALID' });
    expect(h.fetchFn.mock.calls.every(([url]) => !url.endsWith('/search/jql'))).toBe(true);
  });
});

describe('getSprintHistory', () => {
  const SPRINT_DATES = {
    startDate: '2026-11-02T12:00:00.000Z',
    endDate: '2026-11-16T12:00:00.000Z',
    completeDate: '2026-11-16T12:00:00.000Z',
  };
  const closedSprints = {
    isLast: true,
    values: [
      rawSprint(1, 'closed', {
        startDate: '2026-09-01T12:00:00.000Z',
        endDate: '2026-09-15T12:00:00.000Z',
        completeDate: '2026-09-15T12:00:00.000Z',
      }),
      rawSprint(2, 'closed', SPRINT_DATES),
      rawSprint(3, 'closed'),
    ],
  };
  const changelog = (values: unknown[]) => json(200, { isLast: true, values });
  const sprintEvent = (created: string, from: string, to: string) => ({
    created,
    items: [{ field: 'Sprint', fieldId: SPRINT_FIELD, from, to }],
  });

  function routes(extra: Route[] = []): Route[] {
    return [
      ...extra,
      on('/rest/api/3/field', fieldsResponse),
      on('/project/DEMO/statuses', statusesResponse),
      on('/board/1/sprint', () => json(200, closedSprints)),
      on('/search/jql', (_url, init) => {
        const jql = JSON.parse(init.body as string).jql as string;
        return json(200, {
          isLast: true,
          issues: jql.includes('sprint = 2')
            ? [
                rawIssue('DEMO-1', [2]),
                rawIssue('DEMO-2', [2], {
                  status: { name: 'To Do', statusCategory: { key: 'new' } },
                  resolutiondate: null,
                }),
              ]
            : [rawIssue('DEMO-9', [1])],
        });
      }),
      on('DEMO-1/changelog', () =>
        changelog([
          sprintEvent('2026-10-30T10:00:00.000+0000', '', '2'),
          {
            created: '2026-11-10T10:00:00.000+0000',
            items: [
              {
                field: 'Story point estimate',
                fieldId: POINTS_FIELD,
                fromString: '3.0',
                toString: '5.0',
              },
            ],
          },
          {
            created: '2026-11-12T10:00:00.000+0000',
            items: [{ field: 'status', fieldId: 'status', fromString: 'To Do', toString: 'Done' }],
          },
        ]),
      ),
      on('DEMO-2/changelog', () =>
        changelog([sprintEvent('2026-11-05T10:00:00.000+0000', '', '2')]),
      ),
    ];
  }

  it('lee los últimos sprints cerrados, calcula cada uno e informa las llamadas', async () => {
    const h = harness(routes([on('DEMO-9/changelog', () => changelog([]))]));
    const onCalls = vi.fn();
    const history = await h.provider.getSprintHistory(config(), { lastClosed: 2, onCalls });
    // El sprint 3 no tiene completeDate: se descarta. Quedan el 2 (más reciente) y el 1.
    expect(history.map((sprint) => sprint.sprintId)).toEqual(['2', '1']);
    expect(history[0]).toMatchObject({
      committed: { points: 3, issues: 1 },
      added: { points: 5, issues: 1 },
      completed: { points: 5, issues: 1 },
      historyComplete: true,
    });
    // sprints + campo + estados + 2 búsquedas + 3 changelogs.
    expect(onCalls).toHaveBeenCalledOnce();
    expect(onCalls).toHaveBeenCalledWith(8);
    expect(h.fetchFn).toHaveBeenCalledTimes(8);
  });

  it('con sprintIds calcula solo esos sprints, sin importar lastClosed', async () => {
    const h = harness(routes([on('DEMO-9/changelog', () => changelog([]))]));
    const history = await h.provider.getSprintHistory(config(), {
      lastClosed: 1,
      sprintIds: ['1'],
    });
    expect(history.map((sprint) => sprint.sprintId)).toEqual(['1']);
    // sprints + campo + estados + 1 búsqueda + 1 changelog.
    expect(h.fetchFn).toHaveBeenCalledTimes(5);
  });

  it('por defecto pide los 10 últimos y con 0 no pide nada más que los sprints', async () => {
    const h = harness(routes());
    expect(await h.provider.getSprintHistory(config(), { lastClosed: 0 })).toEqual([]);
    expect(h.fetchFn).toHaveBeenCalledTimes(1);
  });

  it('el historial de un issue que reaparece en varios sprints se pide una sola vez', async () => {
    const both = routes([
      on('/search/jql', () => json(200, { isLast: true, issues: [rawIssue('DEMO-1', [1, 2])] })),
    ]);
    const h = harness(both);
    const history = await h.provider.getSprintHistory(config(), { lastClosed: 2 });
    expect(history).toHaveLength(2);
    const urls = h.fetchFn.mock.calls.map(([url]) => url);
    expect(urls.filter((url) => url.includes('DEMO-1/changelog'))).toHaveLength(1);
  });

  it('sin historial disponible de un issue no falla y marca historyComplete false', async () => {
    const h = harness(routes([on('DEMO-2/changelog', () => json(403, {}))]));
    const [sprint] = await h.provider.getSprintHistory(config(), { lastClosed: 1 });
    expect(sprint!.historyComplete).toBe(false);
    expect(sprint!.committed.issues).toBeGreaterThan(0);
  });

  it('sin campo de puntos devuelve las cantidades con points en null', async () => {
    const h = harness(routes());
    const [sprint] = await h.provider.getSprintHistory(config({ storyPointsField: null }), {
      lastClosed: 1,
    });
    expect(sprint).toMatchObject({
      committed: { points: null, issues: 1 },
      added: { points: null, issues: 1 },
      historyComplete: false,
    });
  });

  it('pagina el historial de un issue con startAt', async () => {
    const pages = [
      { isLast: false, values: [sprintEvent('2026-10-30T10:00:00.000+0000', '', '2')] },
      { isLast: true, values: [] },
    ];
    const h = harness(routes([on('DEMO-1/changelog', () => json(200, pages.shift()))]));
    await h.provider.getSprintHistory(config(), { lastClosed: 1 });
    const urls = h.fetchFn.mock.calls
      .map(([url]) => url)
      .filter((url) => url.includes('DEMO-1/changelog'));
    expect(urls).toHaveLength(2);
    expect(urls[1]).toContain('startAt=1');
  });

  it('las credenciales inválidas en el historial sí fallan', async () => {
    const h = harness(routes([on('DEMO-1/changelog', () => json(401, {}))]));
    expect(await errorOf(h.provider.getSprintHistory(config(), { lastClosed: 1 }))).toMatchObject({
      code: 'JIRA_AUTH',
    });
  });
});
