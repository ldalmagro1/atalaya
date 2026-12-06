import { beforeEach, describe, expect, it } from 'vitest';
import type { ChangeSetInput } from '@atalaya/contracts';
import type { Db } from '@atalaya/core';
import { RepoStore } from '../repos/repo-store.js';
import { createTestDb } from '../test-db.js';
import { BacklogChangeStore, MAX_HISTORY } from './store.js';

const ops: ChangeSetInput['ops'] = [
  {
    type: 'update_fields',
    key: 'DEMO-1',
    before: { summary: 'Viejo' },
    after: { summary: 'Nuevo' },
  },
  { type: 'transition', key: 'DEMO-1', before: 'To Do', after: 'In Progress' },
];

describe('BacklogChangeStore', () => {
  let db: Db;
  let store: BacklogChangeStore;
  let repoId: number;

  const input = (patch: Partial<ChangeSetInput> = {}): ChangeSetInput => ({
    repoId,
    originTool: 'linter',
    title: 'Cambio de prueba',
    ops,
    ...patch,
  });

  beforeEach(() => {
    db = createTestDb();
    store = new BacklogChangeStore(db);
    repoId = new RepoStore(db).create('ejemplo', 'repo').id;
  });

  it('registra un cambio pendiente con un resultado pendiente por operación', () => {
    const change = store.create(input(), new Date('2026-12-06T15:00:00Z'));
    expect(change).toMatchObject({
      id: 1,
      repoId,
      originTool: 'linter',
      status: 'pending',
      createdAt: '2026-12-06T15:00:00.000Z',
      appliedAt: null,
      undoneAt: null,
    });
    expect(change.ops).toEqual(ops);
    expect(change.results).toEqual([{ status: 'pending' }, { status: 'pending' }]);
    expect(store.get(change.id)).toEqual(change);
  });

  it('get devuelve null y require da 404 si no existe', () => {
    expect(store.get(99)).toBeNull();
    expect(() => store.require(99)).toThrowError(expect.objectContaining({ status: 404 }));
  });

  it('lista los cambios del repositorio, el más reciente primero, sin mezclar repositorios', () => {
    const other = new RepoStore(db).create('ejemplo', 'otro').id;
    const first = store.create(input({ title: 'Uno' }));
    store.create(input({ repoId: other, title: 'De otro' }));
    const third = store.create(input({ title: 'Tres' }));
    expect(store.list(repoId).map((change) => change.id)).toEqual([third.id, first.id]);
    expect(store.list(other)).toHaveLength(1);
  });

  it('el listado no pasa del tope', () => {
    for (let i = 0; i < MAX_HISTORY + 5; i += 1) store.create(input());
    expect(store.list(repoId)).toHaveLength(MAX_HISTORY);
  });

  it('save guarda el resultado y las fechas solo si el estado era uno de los esperados', () => {
    const { id } = store.create(input());
    const results = [{ status: 'applied' as const }, { status: 'failed' as const, code: 'X' }];
    const at = '2026-12-06T16:00:00.000Z';
    expect(
      store.save(id, ['pending'], { status: 'partially_applied', results, appliedAt: at }),
    ).toBe(true);
    expect(store.require(id)).toMatchObject({
      status: 'partially_applied',
      results,
      appliedAt: at,
      undoneAt: null,
    });
    // Un segundo pedido que esperaba «pending» no pisa el resultado.
    expect(store.save(id, ['pending'], { status: 'applied', results })).toBe(false);
    expect(store.require(id).status).toBe('partially_applied');
    expect(
      store.save(id, ['applied', 'partially_applied'], { status: 'undone', results, undoneAt: at }),
    ).toBe(true);
    expect(store.require(id)).toMatchObject({ status: 'undone', undoneAt: at, appliedAt: at });
  });

  it('un registro dañado en la base da BACKLOG_CHANGE_CORRUPT y no rompe el listado ajeno', () => {
    const { id } = store.create(input());
    db.prepare("UPDATE gateway_backlog_changes SET ops_json = 'no es json' WHERE id = ?").run(id);
    expect(() => store.require(id)).toThrowError(
      expect.objectContaining({ code: 'BACKLOG_CHANGE_CORRUPT' }),
    );
  });

  it('la base rechaza un estado desconocido y borra el historial con el repositorio', () => {
    const { id } = store.create(input());
    expect(() =>
      db.prepare("UPDATE gateway_backlog_changes SET status = 'rara' WHERE id = ?").run(id),
    ).toThrow();
    new RepoStore(db).delete(repoId);
    expect(store.get(id)).toBeNull();
  });
});
