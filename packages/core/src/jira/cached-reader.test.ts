import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  defaultJiraConfig,
  defaultRepoConfig,
  type RepoConfig,
  type SprintHistory,
  type TaskIssue,
  type TaskSprint,
} from '@atalaya/contracts';
import { runCoreMigrations } from '../db/core-migrations.js';
import { openDatabase, type Db } from '../db/open.js';
import { AppError } from '../lib/errors.js';
import type { TaskProvider } from '../tasks/types.js';
import { createCachedTaskReader } from './cached-reader.js';

const BASE = 'https://ejemplo.atlassian.net';
const T0 = new Date('2026-12-01T10:00:00.000Z');

const dbs: Db[] = [];
afterEach(() => {
  for (const db of dbs.splice(0)) db.close();
});

function config(jira: Record<string, unknown> | null = {}): RepoConfig {
  return {
    ...defaultRepoConfig(),
    jira: jira && { ...defaultJiraConfig('DEMO'), boardId: '1', ...jira },
  };
}

const issue = (key: string): TaskIssue => ({
  key,
  id: key.replace(/\D/g, ''),
  url: `${BASE}/browse/${key}`,
  summary: `Resumen de ${key}`,
  description: null,
  type: 'story',
  status: { name: 'To Do', category: 'todo' },
  points: 3,
  assignee: null,
  epicKey: null,
  parentKey: null,
  labels: [],
  sprintIds: [],
  links: [],
  createdAt: '2026-11-01T10:00:00.000Z',
  updatedAt: '2026-11-02T10:00:00.000Z',
  resolvedAt: null,
});

const sprint = (id: string, completeDate: string): TaskSprint => ({
  id,
  boardId: '1',
  name: `Sprint ${id}`,
  state: 'closed',
  goal: null,
  startDate: '2026-09-01T12:00:00.000Z',
  endDate: completeDate,
  completeDate,
});

const history = (sprintId: string, historyComplete = true): SprintHistory => ({
  sprintId,
  name: `Sprint ${sprintId}`,
  startDate: '2026-09-01T12:00:00.000Z',
  endDate: '2026-09-15T12:00:00.000Z',
  completeDate: '2026-09-15T12:00:00.000Z',
  committed: { points: 3, issues: 1 },
  added: { points: null, issues: 0 },
  removed: { points: null, issues: 0 },
  completed: { points: 3, issues: 1 },
  carriedOver: [],
  historyComplete,
});

const unavailable = () => new AppError('JIRA_UNAVAILABLE', 'Jira no responde.', 502);

function harness(ttlSeconds?: number) {
  const db = openDatabase({ path: ':memory:' });
  dbs.push(db);
  runCoreMigrations(db);
  let now = T0.getTime();
  const closed = [sprint('1', '2026-09-15T12:00:00.000Z'), sprint('2', '2026-10-15T12:00:00.000Z')];
  const provider = {
    searchIssues: vi.fn(async () => ({ issues: [issue('DEMO-1')] })),
    getIssue: vi.fn(async (_config: RepoConfig, key: string) => issue(key)),
    listBoards: vi.fn(async () => [{ id: '1', name: 'Tablero', type: 'scrum' as const }]),
    listSprints: vi.fn(async () => closed),
    getSprintIssues: vi.fn(async () => [issue('DEMO-2')]),
    getSprintHistory: vi.fn(async (_config: RepoConfig, options?: { sprintIds?: string[] }) =>
      (options?.sprintIds ?? ['2', '1']).map((id) => history(id)),
    ),
  };
  const reader = createCachedTaskReader({
    provider: provider as unknown as TaskProvider,
    db,
    baseUrl: BASE,
    ...(ttlSeconds === undefined ? {} : { ttlSeconds }),
    now: () => new Date(now),
  });
  return { db, provider, reader, advance: (seconds: number) => (now += seconds * 1000) };
}

describe('createCachedTaskReader', () => {
  it('una segunda lectura dentro del TTL no llama a la API y conserva cachedAt', async () => {
    const h = harness();
    const first = await h.reader.getIssue(config(), 'DEMO-1');
    h.advance(299);
    const second = await h.reader.getIssue(config(), 'DEMO-1');
    expect(h.provider.getIssue).toHaveBeenCalledTimes(1);
    expect(second).toEqual({ data: issue('DEMO-1'), cachedAt: T0.toISOString(), stale: false });
    expect(second.cachedAt).toBe(first.cachedAt);
  });

  it('cada operación de lectura se guarda y no vuelve a llamar dentro del TTL', async () => {
    const h = harness();
    const c = config();
    for (let i = 0; i < 2; i += 1) {
      await h.reader.searchIssues(c, { scope: 'backlog' }, { maxResults: 5 });
      await h.reader.listBoards(c);
      await h.reader.listSprints(c, { state: 'closed' });
      await h.reader.getSprintIssues(c, '2');
    }
    expect(h.provider.searchIssues).toHaveBeenCalledTimes(1);
    expect(h.provider.listBoards).toHaveBeenCalledTimes(1);
    expect(h.provider.listSprints).toHaveBeenCalledTimes(1);
    expect(h.provider.getSprintIssues).toHaveBeenCalledTimes(1);
  });

  it('la clave distingue los parámetros y el orden de las claves no importa', async () => {
    const h = harness();
    const c = config();
    await h.reader.searchIssues(c, { scope: 'sprint', sprintId: '1' });
    await h.reader.searchIssues(c, { sprintId: '1', scope: 'sprint' });
    expect(h.provider.searchIssues).toHaveBeenCalledTimes(1);
    await h.reader.searchIssues(c, { scope: 'sprint', sprintId: '2' });
    await h.reader.searchIssues(c, { scope: 'sprint', sprintId: '1' }, { maxResults: 1 });
    await h.reader.listSprints(c);
    await h.reader.listSprints(c, { state: 'active' });
    expect(h.provider.searchIssues).toHaveBeenCalledTimes(3);
    expect(h.provider.listSprints).toHaveBeenCalledTimes(2);
  });

  it('vencido el TTL vuelve a llamar y actualiza cachedAt', async () => {
    const h = harness(60);
    await h.reader.getIssue(config(), 'DEMO-1');
    h.advance(61);
    const again = await h.reader.getIssue(config(), 'DEMO-1');
    expect(h.provider.getIssue).toHaveBeenCalledTimes(2);
    expect(again.cachedAt).toBe(new Date(T0.getTime() + 61_000).toISOString());
  });

  it('refresh: true fuerza la consulta y actualiza cachedAt', async () => {
    const h = harness();
    await h.reader.getIssue(config(), 'DEMO-1');
    h.advance(10);
    const forced = await h.reader.getIssue(config(), 'DEMO-1', { refresh: true });
    expect(h.provider.getIssue).toHaveBeenCalledTimes(2);
    expect(forced.cachedAt).toBe(new Date(T0.getTime() + 10_000).toISOString());
    expect(forced.stale).toBe(false);
    const after = await h.reader.getIssue(config(), 'DEMO-1');
    expect(h.provider.getIssue).toHaveBeenCalledTimes(2);
    expect(after.cachedAt).toBe(forced.cachedAt);
  });

  it('con Jira caído y un dato en caché lo devuelve con stale: true, aunque haya vencido', async () => {
    const h = harness(60);
    await h.reader.getIssue(config(), 'DEMO-1');
    h.advance(600);
    h.provider.getIssue.mockRejectedValueOnce(unavailable());
    const stale = await h.reader.getIssue(config(), 'DEMO-1');
    expect(stale).toEqual({ data: issue('DEMO-1'), cachedAt: T0.toISOString(), stale: true });
    h.provider.getIssue.mockRejectedValueOnce(unavailable());
    const forced = await h.reader.getIssue(config(), 'DEMO-1', { refresh: true });
    expect(forced.stale).toBe(true);
  });

  it('sin dato en caché, o con un error que no es de disponibilidad, el error se propaga', async () => {
    const h = harness(60);
    h.provider.getIssue.mockRejectedValueOnce(unavailable());
    await expect(h.reader.getIssue(config(), 'DEMO-1')).rejects.toMatchObject({
      code: 'JIRA_UNAVAILABLE',
    });
    await h.reader.getIssue(config(), 'DEMO-1');
    h.advance(600);
    for (const code of ['JIRA_AUTH', 'JIRA_FORBIDDEN', 'JIRA_ISSUE_NOT_FOUND']) {
      h.provider.getIssue.mockRejectedValueOnce(new AppError(code, 'Error.', 502));
      await expect(h.reader.getIssue(config(), 'DEMO-1')).rejects.toMatchObject({ code });
    }
  });

  it('sin proyecto vinculado no guarda nada y falla como el proveedor', async () => {
    const h = harness();
    h.provider.getIssue.mockRejectedValueOnce(new AppError('JIRA_NOT_LINKED', 'Sin Jira.', 400));
    await expect(h.reader.getIssue(config(null), 'DEMO-1')).rejects.toMatchObject({
      code: 'JIRA_NOT_LINKED',
    });
    expect(h.db.prepare('SELECT COUNT(*) AS n FROM core_jira_cache').get()).toEqual({ n: 0 });
  });

  it('guarda con scope sitio/proyecto y separa proyectos y configuraciones distintas', async () => {
    const h = harness();
    await h.reader.getIssue(config(), 'DEMO-1');
    expect(h.db.prepare('SELECT DISTINCT scope FROM core_jira_cache').all()).toEqual([
      { scope: 'ejemplo.atlassian.net/DEMO' },
    ]);
    await h.reader.getIssue(config({ storyPointsField: 'customfield_1' }), 'DEMO-1');
    await h.reader.getIssue(config({ projectKey: 'OTRO' }), 'DEMO-1');
    expect(h.provider.getIssue).toHaveBeenCalledTimes(3);
    // `writeEnabled` no cambia lo que se lee.
    await h.reader.getIssue(config({ writeEnabled: true }), 'DEMO-1');
    expect(h.provider.getIssue).toHaveBeenCalledTimes(3);
  });

  it('lo guardado que ya no cumple el contrato se vuelve a pedir', async () => {
    const h = harness();
    await h.reader.getIssue(config(), 'DEMO-1');
    h.db.prepare('UPDATE core_jira_cache SET payload_json = \'{"key":1}\'').run();
    await h.reader.getIssue(config(), 'DEMO-1');
    expect(h.provider.getIssue).toHaveBeenCalledTimes(2);
  });

  describe('getSprintHistory', () => {
    it('el historial de un sprint cerrado no se vuelve a pedir, ni vencido el TTL', async () => {
      const h = harness(60);
      const first = await h.reader.getSprintHistory(config());
      expect(first.data.map((item) => item.sprintId)).toEqual(['2', '1']);
      expect(h.provider.getSprintHistory).toHaveBeenCalledTimes(1);
      h.advance(86_400);
      const onCalls = vi.fn();
      const second = await h.reader.getSprintHistory(config(), { onCalls });
      // Vence la lista de sprints, no los historiales.
      expect(h.provider.listSprints).toHaveBeenCalledTimes(2);
      expect(h.provider.getSprintHistory).toHaveBeenCalledTimes(1);
      expect(second.data).toEqual(first.data);
      expect(onCalls).toHaveBeenCalledWith(0);
    });

    it('pide solo los sprints que faltan', async () => {
      const h = harness();
      await h.reader.getSprintHistory(config(), { lastClosed: 1 });
      expect(h.provider.getSprintHistory).toHaveBeenLastCalledWith(config(), { sprintIds: ['2'] });
      const both = await h.reader.getSprintHistory(config(), { lastClosed: 2 });
      expect(h.provider.getSprintHistory).toHaveBeenLastCalledWith(config(), { sprintIds: ['1'] });
      expect(both.data.map((item) => item.sprintId)).toEqual(['2', '1']);
      await h.reader.getSprintHistory(config(), { lastClosed: 2 });
      expect(h.provider.getSprintHistory).toHaveBeenCalledTimes(2);
    });

    it('pasa onCalls al proveedor cuando falta algún sprint', async () => {
      const h = harness();
      const onCalls = vi.fn();
      await h.reader.getSprintHistory(config(), { onCalls });
      expect(h.provider.getSprintHistory).toHaveBeenCalledWith(config(), {
        sprintIds: ['2', '1'],
        onCalls,
      });
    });

    it('refresh: true vuelve a pedir también los historiales completos', async () => {
      const h = harness();
      await h.reader.getSprintHistory(config());
      await h.reader.getSprintHistory(config(), { refresh: true });
      expect(h.provider.getSprintHistory).toHaveBeenCalledTimes(2);
      expect(h.provider.listSprints).toHaveBeenCalledTimes(2);
    });

    it('un historial incompleto se reintenta al vencer el TTL', async () => {
      const h = harness(60);
      h.provider.getSprintHistory.mockResolvedValueOnce([history('2', false), history('1')]);
      await h.reader.getSprintHistory(config());
      await h.reader.getSprintHistory(config());
      expect(h.provider.getSprintHistory).toHaveBeenCalledTimes(1);
      h.advance(61);
      await h.reader.getSprintHistory(config());
      expect(h.provider.getSprintHistory).toHaveBeenCalledTimes(2);
      expect(h.provider.getSprintHistory).toHaveBeenLastCalledWith(config(), { sprintIds: ['2'] });
    });

    it('con Jira caído, la lista guardada y los historiales guardados llegan con stale: true', async () => {
      const h = harness(60);
      await h.reader.getSprintHistory(config());
      h.advance(600);
      h.provider.listSprints.mockRejectedValueOnce(unavailable());
      const result = await h.reader.getSprintHistory(config());
      expect(result.stale).toBe(true);
      expect(result.data.map((item) => item.sprintId)).toEqual(['2', '1']);
      expect(result.cachedAt).toBe(T0.toISOString());
    });

    it('si faltan historiales y Jira no responde, falla', async () => {
      const h = harness();
      h.provider.getSprintHistory.mockRejectedValueOnce(unavailable());
      await expect(h.reader.getSprintHistory(config())).rejects.toMatchObject({
        code: 'JIRA_UNAVAILABLE',
      });
    });

    it('sin sprints cerrados devuelve una lista vacía sin pedir historial', async () => {
      const h = harness();
      h.provider.listSprints.mockResolvedValueOnce([]);
      const result = await h.reader.getSprintHistory(config());
      expect(result.data).toEqual([]);
      expect(h.provider.getSprintHistory).not.toHaveBeenCalled();
    });
  });

  describe('invalidate', () => {
    it('borra las lecturas del proyecto pero conserva el historial de sprints cerrados', async () => {
      const h = harness();
      const c = config();
      await h.reader.getIssue(c, 'DEMO-1');
      await h.reader.getSprintIssues(c, '2');
      await h.reader.getSprintHistory(c);
      await h.reader.getIssue(config({ projectKey: 'OTRO' }), 'OTRO-1');
      // issue, sprint-issues, sprints:closed (y su historial x2) del proyecto, más otro proyecto.
      expect(h.reader.invalidate(c)).toBe(3);
      await h.reader.getIssue(c, 'DEMO-1');
      await h.reader.getSprintHistory(c);
      expect(h.provider.getIssue).toHaveBeenCalledTimes(3);
      expect(h.provider.getSprintHistory).toHaveBeenCalledTimes(1);
      await h.reader.getIssue(config({ projectKey: 'OTRO' }), 'OTRO-1');
      expect(h.provider.getIssue).toHaveBeenCalledTimes(3);
    });

    it('acepta prefijos para borrar solo un issue o el historial', async () => {
      const h = harness();
      const c = config();
      await h.reader.getIssue(c, 'DEMO-1');
      await h.reader.getIssue(c, 'DEMO-2');
      await h.reader.getSprintHistory(c);
      expect(h.reader.invalidate(c, ['issue:DEMO-1'])).toBe(1);
      expect(h.reader.invalidate(c, ['sprint-history:'])).toBe(2);
      await h.reader.getSprintHistory(c);
      expect(h.provider.getSprintHistory).toHaveBeenCalledTimes(2);
      await h.reader.getIssue(c, 'DEMO-2');
      expect(h.provider.getIssue).toHaveBeenCalledTimes(2);
    });
  });
});
