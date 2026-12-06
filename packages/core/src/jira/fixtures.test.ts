import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { defaultJiraConfig, defaultRepoConfig, type RepoConfig } from '@atalaya/contracts';
import { runCoreMigrations } from '../db/core-migrations.js';
import { openDatabase, type Db } from '../db/open.js';
import { createCachedTaskReader } from './cached-reader.js';
import { createJiraProvider, type JiraFetch } from './client.js';

/**
 * El adaptador contra respuestas grabadas y anonimizadas de Jira (`test/fixtures/jira/`), con un
 * cliente falso: sin red ni credenciales.
 */
const FIXTURES = resolve(import.meta.dirname, '..', '..', 'test', 'fixtures', 'jira');
const BASE = 'https://ejemplo.atlassian.net';
const SPRINT_FIELD = 'customfield_10020';

function fixture<T = unknown>(name: string): T {
  return JSON.parse(readFileSync(resolve(FIXTURES, `${name}.json`), 'utf8')) as T;
}
const json = (body: unknown) =>
  new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });

interface RawIssue {
  key: string;
  fields: Record<string, unknown>;
}

/** Lo que haría Jira con cada pedido que hace el adaptador, a partir de los archivos. */
function fakeJira(): JiraFetch {
  return async (url, init) => {
    const { pathname, searchParams } = new URL(url);
    if (pathname === '/rest/api/3/field') return json(fixture('fields'));
    if (pathname === '/rest/api/3/project/DEMO/statuses') return json(fixture('statuses'));
    if (pathname === '/rest/agile/1.0/board') return json(fixture('boards'));
    if (pathname === '/rest/agile/1.0/board/1/sprint') {
      const all = fixture<{ values: { state: string }[] }>('sprints');
      const state = searchParams.get('state');
      return json({ ...all, values: all.values.filter((s) => !state || s.state === state) });
    }
    if (pathname === '/rest/api/3/search/jql') {
      const { jql } = JSON.parse(init.body as string) as { jql: string };
      const sprintId = /sprint = (\d+)/.exec(jql)?.[1];
      const all = fixture<{ issues: RawIssue[] }>('search');
      const inSprint = (issue: RawIssue) =>
        (issue.fields[SPRINT_FIELD] as { id: number }[]).some((s) => String(s.id) === sprintId);
      return json({
        issues: all.issues.filter((issue) => !sprintId || inSprint(issue)),
        isLast: true,
      });
    }
    const changelog = /^\/rest\/api\/3\/issue\/(DEMO-\d+)\/changelog$/.exec(pathname);
    if (changelog) return json(fixture(`changelog-${changelog[1]}`));
    return new Response('{}', { status: 404 });
  };
}

const config = (): RepoConfig => ({
  ...defaultRepoConfig(),
  jira: { ...defaultJiraConfig('DEMO'), boardId: '1', storyPointsField: 'customfield_10016' },
});

function setup() {
  const fetchFn = vi.fn<JiraFetch>(fakeJira());
  const provider = createJiraProvider({
    baseUrl: BASE,
    email: 'persona1@ejemplo.test',
    apiToken: 'token-de-prueba',
    fetchFn,
  });
  return { fetchFn, provider };
}

const dbs: Db[] = [];
afterEach(() => {
  for (const db of dbs.splice(0)) db.close();
});

describe('JiraProvider contra los fixtures', () => {
  it('traduce la búsqueda al modelo neutral', async () => {
    const { provider } = setup();
    const { issues } = await provider.searchIssues(config(), { scope: 'project' });
    expect(issues.map((issue) => issue.key)).toEqual(['DEMO-4', 'DEMO-3', 'DEMO-2', 'DEMO-1']);
    expect(issues[2]).toMatchObject({
      key: 'DEMO-2',
      type: 'story',
      status: { name: 'Done', category: 'done' },
      points: 5,
      sprintIds: ['1', '2'],
      url: `${BASE}/browse/DEMO-2`,
    });
    expect(issues[3]!.summary).toMatch(/^Resumen ficticio/);
  });

  it('lista tableros y sprints', async () => {
    const { provider } = setup();
    await expect(provider.listBoards(config())).resolves.toEqual([
      { id: '1', name: 'Tablero ficticio 1', type: 'scrum' },
    ]);
    const sprints = await provider.listSprints(config());
    expect(sprints.map((s) => [s.id, s.state])).toEqual([
      ['1', 'closed'],
      ['2', 'closed'],
      ['3', 'active'],
    ]);
    await expect(provider.listSprints(config(), { state: 'active' })).resolves.toHaveLength(1);
  });

  it('calcula el historial de los sprints cerrados con el changelog', async () => {
    const { provider } = setup();
    const history = await provider.getSprintHistory(config());
    expect(history.map((sprint) => sprint.sprintId)).toEqual(['2', '1']);
    const [second, first] = history;
    expect(first).toMatchObject({
      committed: { points: 6, issues: 2 },
      added: { points: 0, issues: 0 },
      removed: { points: 0, issues: 0 },
      completed: { points: 3, issues: 1 },
      carriedOver: ['DEMO-2'],
      historyComplete: true,
    });
    expect(second).toMatchObject({
      committed: { points: 8, issues: 1 },
      added: { points: 5, issues: 1 },
      completed: { points: 13, issues: 2 },
      carriedOver: [],
      historyComplete: true,
    });
  });
});

describe('caché sobre los fixtures', () => {
  function cached() {
    const { fetchFn, provider } = setup();
    const db = openDatabase({ path: ':memory:' });
    dbs.push(db);
    runCoreMigrations(db);
    return { fetchFn, reader: createCachedTaskReader({ provider, db, baseUrl: BASE }) };
  }

  it('la segunda lectura no llama a la API y refresh la fuerza', async () => {
    const { fetchFn, reader } = cached();
    const first = await reader.getSprintIssues(config(), '1');
    const calls = fetchFn.mock.calls.length;
    expect(calls).toBeGreaterThan(0);
    const second = await reader.getSprintIssues(config(), '1');
    expect(fetchFn).toHaveBeenCalledTimes(calls);
    expect(second).toEqual(first);
    await reader.getSprintIssues(config(), '1', { refresh: true });
    expect(fetchFn.mock.calls.length).toBeGreaterThan(calls);
  });

  it('el historial de los sprints cerrados se pide una sola vez', async () => {
    const { fetchFn, reader } = cached();
    const first = await reader.getSprintHistory(config());
    const calls = fetchFn.mock.calls.length;
    const second = await reader.getSprintHistory(config());
    expect(fetchFn).toHaveBeenCalledTimes(calls);
    expect(second.data).toEqual(first.data);
    expect(second.stale).toBe(false);
  });

  it('con Jira caído devuelve lo guardado con stale: true', async () => {
    const { fetchFn, reader } = cached();
    const first = await reader.listBoards(config());
    fetchFn.mockRejectedValue(new Error('sin red'));
    const forced = await reader.listBoards(config(), { refresh: true });
    expect(forced).toEqual({ ...first, stale: true });
  });
});
