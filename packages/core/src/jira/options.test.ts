import { describe, expect, it, vi } from 'vitest';
import { JiraOptionsResponse, defaultJiraConfig, defaultRepoConfig } from '@atalaya/contracts';
import { AppError } from '../lib/errors.js';
import { createTaskProvider } from '../tasks/provider.js';
import { createJiraProvider, type JiraFetch } from './client.js';

/** Respuestas inventadas con la forma de la API de Jira; sin red. */

const TOKEN = 'jira_token_SECRETO_DE_PRUEBA_123456';
const credentials = (fetchFn: JiraFetch) => ({
  baseUrl: 'https://ejemplo.atlassian.net',
  email: 'persona@ejemplo.test',
  apiToken: TOKEN,
  fetchFn,
});

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const board = (id: number, type: string) => ({ id, name: `Tablero ${id}`, type });
const field = (id: string, name: string, type = 'number', custom = true) => ({
  id,
  name,
  custom,
  schema: { type },
});

type Route = (url: URL) => Response;

function fakeJira(overrides: Record<string, Route> = {}) {
  const routes: Record<string, Route> = {
    '/rest/api/3/project/DEMO': () => json({ key: 'DEMO', name: 'Proyecto demo' }),
    '/rest/api/3/field': () =>
      json([
        field('customfield_10028', 'Story Points'),
        field('customfield_10016', 'Story point estimate'),
        field('customfield_10001', 'Story point estimate', 'string'),
        { id: 'summary', name: 'Summary', custom: false },
      ]),
    '/rest/api/3/issueLinkType': () =>
      json({
        issueLinkTypes: [
          { name: 'Relates', inward: 'relates to', outward: 'relates to' },
          { name: 'Blocks', inward: 'is blocked by', outward: 'blocks' },
        ],
      }),
    '/rest/api/3/project/DEMO/statuses': () => {
      const status = (name: string, key: string) => ({ name, statusCategory: { key } });
      return json([
        { statuses: [status('To Do', 'new'), status('Done', 'done')] },
        {
          statuses: [
            status('To Do', 'new'),
            status('In Progress', 'indeterminate'),
            status('Raro', 'undefined'),
          ],
        },
      ]);
    },
    '/rest/agile/1.0/board': () => json({ isLast: true, values: [board(1, 'scrum')] }),
    ...overrides,
  };
  const fetchFn = vi.fn<JiraFetch>(async (url) => {
    const parsed = new URL(url);
    return routes[parsed.pathname]?.(parsed) ?? json({}, 404);
  });
  return { fetchFn, jira: createJiraProvider(credentials(fetchFn)) };
}

const linked = { ...defaultRepoConfig(), jira: defaultJiraConfig('DEMO') };

async function errorOf(promise: Promise<unknown>): Promise<AppError> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof AppError) return error;
  }
  throw new Error('se esperaba un AppError');
}

describe('getOptions', () => {
  it('devuelve tableros, campo de puntos, tipos de vínculo y estados sin repetir', async () => {
    const options = await fakeJira().jira.getOptions('DEMO');
    expect(JiraOptionsResponse.parse(options)).toEqual({
      boards: [{ id: '1', name: 'Tablero 1', type: 'scrum' }],
      pointsField: { id: 'customfield_10016', name: 'Story point estimate' },
      linkTypes: [
        { name: 'Blocks', inward: 'is blocked by', outward: 'blocks' },
        { name: 'Relates', inward: 'relates to', outward: 'relates to' },
      ],
      statuses: [
        { name: 'To Do', category: 'todo' },
        { name: 'Done', category: 'done' },
        { name: 'In Progress', category: 'in_progress' },
        { name: 'Raro', category: 'todo' },
      ],
    });
  });

  it('sin el campo «Story point estimate» no usa otro', async () => {
    const { jira } = fakeJira({
      '/rest/api/3/field': () => json([field('customfield_10028', 'Story Points')]),
    });
    expect((await jira.getOptions('DEMO')).pointsField).toBeNull();
  });

  it('un proyecto inexistente falla antes de pedir lo demás', async () => {
    const { jira, fetchFn } = fakeJira();
    expect((await errorOf(jira.getOptions('NADA'))).code).toBe('JIRA_PROJECT_NOT_FOUND');
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it('una clave mal formada no llega a Jira', async () => {
    const { jira, fetchFn } = fakeJira();
    expect((await errorOf(jira.getOptions('../x'))).code).toBe('JIRA_PROJECT_NOT_FOUND');
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it.each([
    ['/rest/api/3/field', 401, 'JIRA_AUTH'],
    ['/rest/api/3/issueLinkType', 500, 'JIRA_UNAVAILABLE'],
    ['/rest/api/3/project/DEMO/statuses', 404, 'JIRA_PROJECT_NOT_FOUND'],
    ['/rest/agile/1.0/board', 429, 'JIRA_UNAVAILABLE'],
  ])('un fallo en %s (%i) es %s, sin credenciales', async (path, status, code) => {
    const { jira } = fakeJira({ [path]: () => json({ message: TOKEN }, status) });
    const error = await errorOf(jira.getOptions('DEMO'));
    expect(error.code).toBe(code);
    expect(error.message).not.toContain(TOKEN);
  });

  it.each([
    ['otra forma', () => json({ values: 'x' })],
    ['algo que no es JSON', () => new Response('<html>')],
  ])('una respuesta con %s es JIRA_UNAVAILABLE', async (_caso, route) => {
    const { jira } = fakeJira({ '/rest/agile/1.0/board': route });
    expect((await errorOf(jira.getOptions('DEMO'))).code).toBe('JIRA_UNAVAILABLE');
  });
});

describe('listBoards', () => {
  it('pagina con startAt hasta la última página', async () => {
    const { jira, fetchFn } = fakeJira({
      '/rest/agile/1.0/board': (url) =>
        url.searchParams.get('startAt') === '0'
          ? json({ isLast: false, values: [board(1, 'scrum')] })
          : json({ isLast: true, values: [board(2, 'kanban')] }),
    });
    expect((await jira.listBoards(linked)).map((entry) => entry.id)).toEqual(['1', '2']);
    const starts = fetchFn.mock.calls.map(([url]) => new URL(url).searchParams.get('startAt'));
    expect(starts).toEqual(['0', '1']);
  });

  it('corta si Jira nunca cierra la paginación', async () => {
    const { jira, fetchFn } = fakeJira({
      '/rest/agile/1.0/board': () => json({ isLast: false, values: [board(1, 'scrum')] }),
    });
    await jira.listBoards(linked);
    expect(fetchFn).toHaveBeenCalledTimes(20);
  });

  const simple = {
    '/rest/agile/1.0/board': () =>
      json({ isLast: true, values: [board(3, 'simple'), board(4, 'simple'), board(5, 'otro')] }),
    '/rest/agile/1.0/board/3/sprint': () => json({ values: [] }),
  };

  it('un tablero simple es scrum si admite sprints y kanban si Jira los rechaza con 400', async () => {
    const { jira } = fakeJira({
      ...simple,
      '/rest/agile/1.0/board/4/sprint': () => json({}, 400),
    });
    expect(await jira.listBoards(linked)).toEqual([
      { id: '3', name: 'Tablero 3', type: 'scrum' },
      { id: '4', name: 'Tablero 4', type: 'kanban' },
    ]);
  });

  it.each([
    [401, 'JIRA_AUTH'],
    [429, 'JIRA_UNAVAILABLE'],
    [500, 'JIRA_UNAVAILABLE'],
  ])('otro fallo al comprobar los sprints (%i) no adivina el tipo', async (status, code) => {
    const { jira } = fakeJira({
      ...simple,
      '/rest/agile/1.0/board/4/sprint': () => json({}, status),
    });
    expect((await errorOf(jira.listBoards(linked))).code).toBe(code);
  });

  it('sin proyecto vinculado: JIRA_NOT_LINKED y no llama a Jira', async () => {
    const { jira, fetchFn } = fakeJira();
    expect((await errorOf(jira.listBoards(defaultRepoConfig()))).code).toBe('JIRA_NOT_LINKED');
    expect(fetchFn).not.toHaveBeenCalled();
  });
});

describe('operaciones de TaskProvider todavía no disponibles', () => {
  const fetchFn = vi.fn<JiraFetch>();
  const tasks = createTaskProvider(credentials(fetchFn));
  const link = { type: 'blocks', key: 'DEMO-2' } as const;

  it.each<[string, () => Promise<unknown>]>([
    ['ATAL-46', () => tasks.searchIssues(linked, { scope: 'project' })],
    ['ATAL-46', () => tasks.getIssue(linked, 'DEMO-1')],
    ['ATAL-47', () => tasks.listSprints(linked)],
    ['ATAL-47', () => tasks.getSprintIssues(linked, '1')],
    ['ATAL-47', () => tasks.getSprintHistory(linked)],
    ['ATAL-49', () => tasks.createIssue(linked, { type: 'task', summary: 'x' })],
    ['ATAL-49', () => tasks.updateIssue(linked, 'DEMO-1', {})],
    ['ATAL-49', () => tasks.createLink(linked, 'DEMO-1', link)],
    ['ATAL-49', () => tasks.deleteLink(linked, 'DEMO-1', link)],
    ['ATAL-49', () => tasks.moveIssuesToSprint(linked, '1', ['DEMO-1'])],
    ['ATAL-49', () => tasks.moveIssuesToBacklog(linked, ['DEMO-1'])],
    ['ATAL-49', () => tasks.transitionIssue(linked, 'DEMO-1', 'Done')],
  ])('responde 501 hasta %s sin llamar a Jira', async (story, call) => {
    const error = await errorOf(call());
    expect(error).toMatchObject({ code: 'TASK_OPERATION_NOT_AVAILABLE', status: 501 });
    expect(error.message).toContain(story);
    expect(fetchFn).not.toHaveBeenCalled();
  });
});
