import { beforeEach, describe, expect, it } from 'vitest';
import {
  defaultRepoConfig,
  JiraConfig,
  type ChangeOp,
  type ChangeSetInput,
  type Repo,
  type TaskIssue,
  type TaskSprint,
} from '@atalaya/contracts';
import {
  AppError,
  IssueCreatedError,
  type CachedTaskReader,
  type TaskProvider,
} from '@atalaya/core';
import { createTestDb } from '../test-db.js';
import { RepoStore } from '../repos/repo-store.js';
import { createBacklogEngine, type BacklogEngine } from './engine.js';
import { BacklogChangeStore } from './store.js';

const baseIssue = (key: string, patch: Partial<TaskIssue> = {}): TaskIssue => ({
  key,
  id: key.replace('DEMO-', '1000'),
  url: `https://ejemplo.test/browse/${key}`,
  summary: `Título de ${key}`,
  description: null,
  type: 'story',
  status: { name: 'To Do', category: 'todo' },
  points: null,
  assignee: null,
  epicKey: null,
  parentKey: null,
  labels: [],
  sprintIds: [],
  links: [],
  createdAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-01T10:00:00.000Z',
  resolvedAt: null,
  ...patch,
});

const sprint = (id: string, state: TaskSprint['state'], name = `Sprint ${id}`): TaskSprint => ({
  id,
  boardId: '1',
  name,
  state,
  goal: null,
  startDate: null,
  endDate: null,
  completeDate: null,
});

/** Un Jira en memoria: lecturas y escrituras sobre el mismo estado, con fallos programables. */
class FakeJira {
  issues = new Map<string, TaskIssue>();
  sprints = [sprint('5', 'active'), sprint('6', 'future'), sprint('3', 'closed')];
  writes: string[] = [];
  invalidations = 0;
  stale = false;
  /** Número (desde 1) de la escritura que falla, o 0 si ninguna. */
  failWrite = 0;
  /** El issue se crea, pero el motor no puede leerlo después. */
  createUnreadable = false;
  delay: Promise<void> | null = null;
  noPeople = false;
  /** Número (desde 1) de la escritura que no se puede confirmar (red o 5xx), o 0 si ninguna. */
  unconfirmedWrite = 0;
  /** Se llama justo antes de cada escritura: permite mirar qué guardó el motor hasta ahí. */
  onWrite: (() => void) | null = null;
  private created = 0;

  constructor() {
    for (const key of ['DEMO-1', 'DEMO-2', 'DEMO-3']) this.issues.set(key, baseIssue(key));
  }

  private async write(call: string): Promise<void> {
    this.writes.push(call);
    this.onWrite?.();
    await this.delay;
    if (this.unconfirmedWrite === this.writes.length) {
      throw new AppError(
        'JIRA_WRITE_UNCONFIRMED',
        'No se pudo confirmar el cambio en Jira. Revise el issue antes de reintentar.',
        502,
      );
    }
    if (this.failWrite === this.writes.length) {
      throw new AppError('JIRA_WRITE_FORBIDDEN', 'Sin permiso para este cambio.', 403);
    }
  }

  private issue(key: string): TaskIssue {
    const found = this.issues.get(key);
    if (!found) throw new AppError('JIRA_ISSUE_NOT_FOUND', `No existe ${key}.`, 404);
    return found;
  }

  reader = {
    getIssue: async (_config: unknown, key: string) => ({
      data: structuredClone(this.issue(key)),
      cachedAt: '2026-12-06T12:00:00.000Z',
      stale: this.stale,
    }),
    listSprints: async () => ({
      data: this.sprints,
      cachedAt: '2026-12-06T12:00:00.000Z',
      stale: this.stale,
    }),
    listAssignableUsers: async () => {
      if (this.noPeople) throw new AppError('JIRA_SCOPE_MISSING', 'Falta un permiso.', 403);
      return {
        data: [{ id: 'cuenta-2', name: 'Beto Prueba' }],
        cachedAt: '2026-12-06T12:00:00.000Z',
        stale: false,
      };
    },
    invalidate: () => {
      this.invalidations += 1;
      return 0;
    },
  } as unknown as CachedTaskReader;

  tasks = {
    createIssue: async (_c: unknown, draft: { summary: string }) => {
      await this.write(`create ${draft.summary}`);
      this.created += 1;
      const issue = baseIssue(`DEMO-${100 + this.created}`, { summary: draft.summary });
      this.issues.set(issue.key, issue);
      if (this.createUnreadable) {
        throw new IssueCreatedError(
          issue.key,
          `El issue ${issue.key} se creó en Jira, pero no se pudo leer después.`,
        );
      }
      return issue;
    },
    updateIssue: async (
      _c: unknown,
      key: string,
      changes: { summary?: string; labels?: string[]; points?: number | null },
    ) => {
      await this.write(`update ${key}`);
      Object.assign(this.issue(key), changes);
    },
    createLink: async (_c: unknown, key: string, link: { type: never; key: string }) => {
      await this.write(`link ${key} ${link.type} ${link.key}`);
      this.issue(key).links.push(link);
    },
    deleteLink: async (_c: unknown, key: string, link: { type: string; key: string }) => {
      await this.write(`unlink ${key} ${link.type} ${link.key}`);
      const issue = this.issue(key);
      issue.links = issue.links.filter((l) => !(l.type === link.type && l.key === link.key));
    },
    moveIssuesToSprint: async (_c: unknown, sprintId: string, keys: string[]) => {
      await this.write(`sprint ${sprintId} ${keys.join(',')}`);
      for (const key of keys) this.issue(key).sprintIds = [sprintId];
    },
    moveIssuesToBacklog: async (_c: unknown, keys: string[]) => {
      await this.write(`backlog ${keys.join(',')}`);
      for (const key of keys) this.issue(key).sprintIds = [];
    },
    transitionIssue: async (_c: unknown, key: string, status: string) => {
      await this.write(`transition ${key} ${status}`);
      this.issue(key).status = { name: status, category: 'in_progress' };
    },
  } as unknown as TaskProvider;
}

const NOW = new Date('2026-12-06T15:00:00.000Z');

describe('motor de cambios al backlog', () => {
  let jira: FakeJira;
  let store: BacklogChangeStore;
  let engine: BacklogEngine;
  let repo: Repo;
  let writeEnabled: boolean;
  let withJira: boolean;

  const build = () => {
    const db = createTestDb();
    store = new BacklogChangeStore(db);
    const repos = new RepoStore(db);
    const created = repos.create('ejemplo', 'repo');
    const config = {
      ...defaultRepoConfig(),
      jira: JiraConfig.parse({ projectKey: 'DEMO', boardId: '1', writeEnabled }),
    };
    repo = { ...created, config };
    engine = createBacklogEngine({
      store,
      repos: { get: (id) => (id === repo.id ? repo : null) },
      jira: withJira ? { reader: jira.reader, tasks: jira.tasks } : null,
      now: () => NOW,
    });
  };

  beforeEach(() => {
    jira = new FakeJira();
    writeEnabled = true;
    withJira = true;
    build();
  });

  const input = (ops: ChangeOp[], patch: Partial<ChangeSetInput> = {}): ChangeSetInput => ({
    repoId: repo.id,
    originTool: 'linter',
    title: 'Cambio de prueba',
    ops,
    ...patch,
  });

  const rename: ChangeOp = {
    type: 'update_fields',
    key: 'DEMO-1',
    before: { summary: 'Título de DEMO-1' },
    after: { summary: 'Título corregido' },
  };
  const label: ChangeOp = {
    type: 'update_fields',
    key: 'DEMO-2',
    before: { labels: [] },
    after: { labels: ['calidad'] },
  };
  const link: ChangeOp = {
    type: 'add_link',
    key: 'DEMO-1',
    link: { type: 'blocks', key: 'DEMO-3' },
  };

  async function errorOf(promise: Promise<unknown>): Promise<AppError> {
    try {
      await promise;
    } catch (error) {
      if (error instanceof AppError) return error;
    }
    throw new Error('se esperaba un AppError');
  }

  async function propose(ops: ChangeOp[]) {
    const change = engine.register(input(ops));
    const preview = await engine.preview(change.id);
    return { change, preview };
  }

  it('guarda el resumen de quien propone y lo devuelve en la vista previa; sin él, null', async () => {
    const summary = 'Corrige el título de DEMO-1 para que diga lo que entrega.';
    const withSummary = engine.register(input([rename], { summary }));
    expect(store.require(withSummary.id).summary).toBe(summary);
    expect((await engine.preview(withSummary.id)).summary).toBe(summary);
    const without = engine.register(input([rename]));
    expect((await engine.preview(without.id)).summary).toBeNull();
  });

  it('recorre el flujo: registrar, vista previa, aplicar, historial y deshacer', async () => {
    const { change, preview } = await propose([rename, label, link]);
    expect(preview).toMatchObject({ status: 'pending', hasConflicts: false, writeEnabled: true });
    expect(preview.ops.map((op) => op.title)).toEqual([
      'Editar DEMO-1',
      'Editar DEMO-2',
      'Vincular DEMO-1',
    ]);
    expect(preview.ops[0]!.rows).toEqual([
      { label: 'Título', before: 'Título de DEMO-1', after: 'Título corregido' },
    ]);
    expect(jira.writes).toEqual([]);

    const applied = await engine.apply(change.id, preview.previewHash);
    expect(applied).toMatchObject({
      status: 'applied',
      appliedAt: NOW.toISOString(),
      results: [{ status: 'applied' }, { status: 'applied' }, { status: 'applied' }],
    });
    expect(jira.issues.get('DEMO-1')!.summary).toBe('Título corregido');
    expect(jira.invalidations).toBe(1);
    expect(store.list(repo.id).map((c) => c.status)).toEqual(['applied']);

    const undone = await engine.undo(change.id);
    expect(undone).toMatchObject({ status: 'undone', undoneAt: NOW.toISOString() });
    expect(undone.results.map((r) => r.status)).toEqual(['undone', 'undone', 'undone']);
    // Se revierte en orden inverso.
    expect(jira.writes.slice(3)).toEqual([
      'unlink DEMO-1 blocks DEMO-3',
      'update DEMO-2',
      'update DEMO-1',
    ]);
    expect(jira.issues.get('DEMO-1')!.summary).toBe('Título de DEMO-1');
    expect(jira.issues.get('DEMO-1')!.links).toEqual([]);
    expect(jira.invalidations).toBe(2);
  });

  describe('409', () => {
    it('PREVIEW_MISMATCH si el hash no es el de la vista previa', async () => {
      const { change } = await propose([rename]);
      const error = await errorOf(engine.apply(change.id, 'a'.repeat(64)));
      expect(error).toMatchObject({ code: 'PREVIEW_MISMATCH', status: 409 });
      expect(jira.writes).toEqual([]);
      expect(store.require(change.id).status).toBe('pending');
    });

    it('PREVIEW_MISMATCH si Jira cambió entre la vista previa y aplicar', async () => {
      const { change, preview } = await propose([rename]);
      jira.issues.get('DEMO-1')!.summary = 'Otro título';
      const error = await errorOf(engine.apply(change.id, preview.previewHash));
      expect(error.code).toBe('PREVIEW_MISMATCH');
      expect(jira.writes).toEqual([]);
    });

    it('CONFLICT si Jira cambió después de proponer: informa los campos y no escribe', async () => {
      const { change } = await propose([rename]);
      jira.issues.get('DEMO-1')!.summary = 'Editado en Jira por otra persona';
      const preview = await engine.preview(change.id);
      expect(preview.hasConflicts).toBe(true);
      expect(preview.ops[0]).toMatchObject({
        conflictFields: ['Título'],
        rows: [{ before: 'Editado en Jira por otra persona', after: 'Título corregido' }],
      });
      const error = await errorOf(engine.apply(change.id, preview.previewHash));
      expect(error).toMatchObject({
        code: 'CONFLICT',
        status: 409,
        conflicts: [{ opIndex: 0, key: 'DEMO-1', fields: ['Título'] }],
      });
      expect(jira.writes).toEqual([]);
      expect(store.require(change.id).status).toBe('pending');
    });

    it('CHANGE_NOT_PENDING al aplicar dos veces', async () => {
      const { change, preview } = await propose([rename]);
      await engine.apply(change.id, preview.previewHash);
      const error = await errorOf(engine.apply(change.id, preview.previewHash));
      expect(error.code).toBe('CHANGE_NOT_PENDING');
      expect(jira.writes).toHaveLength(1);
    });

    it('descarta un cambio pendiente con conflicto sin tocar Jira', async () => {
      const { change } = await propose([rename]);
      jira.issues.get('DEMO-1')!.summary = 'Editado en Jira por otra persona';
      const discarded = await engine.discard(change.id);
      expect(discarded.status).toBe('discarded');
      expect(jira.writes).toEqual([]);
      expect(store.require(change.id).status).toBe('discarded');
      const again = await errorOf(engine.discard(change.id));
      expect(again.code).toBe('CHANGE_NOT_PENDING');
      const apply = await errorOf(engine.apply(change.id, 'a'.repeat(64)));
      expect(apply.code).toBe('CHANGE_NOT_PENDING');
    });

    it('no descarta un cambio ya aplicado', async () => {
      const { change, preview } = await propose([rename]);
      await engine.apply(change.id, preview.previewHash);
      const error = await errorOf(engine.discard(change.id));
      expect(error.code).toBe('CHANGE_NOT_PENDING');
      expect(store.require(change.id).status).toBe('applied');
    });

    it('APPLY_IN_PROGRESS si ya se está aplicando', async () => {
      const { change, preview } = await propose([rename]);
      let release!: () => void;
      jira.delay = new Promise<void>((resolve) => (release = resolve));
      const first = engine.apply(change.id, preview.previewHash);
      await new Promise((resolve) => setTimeout(resolve, 10));
      const second = await errorOf(engine.apply(change.id, preview.previewHash));
      expect(second.code).toBe('APPLY_IN_PROGRESS');
      release();
      expect((await first).status).toBe('applied');
    });
  });

  describe('conflictos de cada operación', () => {
    it('vínculo que ya existe, vínculo que ya no está, otro estado y otro sprint', async () => {
      jira.issues.get('DEMO-1')!.links.push({ type: 'blocks', key: 'DEMO-3' });
      jira.issues.get('DEMO-2')!.status = { name: 'Done', category: 'done' };
      jira.issues.get('DEMO-3')!.sprintIds = ['6'];
      const { preview } = await propose([
        link,
        { type: 'remove_link', key: 'DEMO-2', link: { type: 'relates', key: 'DEMO-3' } },
        { type: 'transition', key: 'DEMO-2', before: 'To Do', after: 'In Progress' },
        {
          type: 'move_to_sprint',
          sprintId: '5',
          keys: ['DEMO-3'],
          before: [{ key: 'DEMO-3', sprintId: null }],
        },
      ]);
      expect(preview.ops.map((op) => op.conflictFields)).toEqual([
        ['El vínculo ya existe'],
        ['El vínculo ya no existe'],
        ['Estado'],
        ['Sprint de DEMO-3'],
      ]);
      expect(preview.hasConflicts).toBe(true);
    });

    it('un issue que ya no existe en Jira es un conflicto', async () => {
      jira.issues.delete('DEMO-1');
      const { preview } = await propose([rename]);
      expect(preview.ops[0]!.conflictFields).toContain('Issue inexistente en Jira');
    });

    it('el sprint se muestra por su nombre y un sprint cerrado no cuenta como ubicación', async () => {
      jira.issues.get('DEMO-1')!.sprintIds = ['3', '5'];
      const { preview } = await propose([
        {
          type: 'move_to_backlog',
          keys: ['DEMO-1'],
          before: [{ key: 'DEMO-1', sprintId: '5' }],
        },
      ]);
      expect(preview.ops[0]).toMatchObject({
        conflictFields: [],
        rows: [{ label: 'DEMO-1', before: 'Sprint 5', after: 'Backlog' }],
      });
    });

    it('no muestra un dato viejo si Jira no responde', async () => {
      const change = engine.register(input([rename]));
      jira.stale = true;
      expect((await errorOf(engine.preview(change.id))).code).toBe('JIRA_UNAVAILABLE');
    });

    it('no deja reescribir una descripción con contenido que Atalaya no soporta', async () => {
      jira.issues.get('DEMO-1')!.description = 'Texto.\n\n[contenido no soportado]';
      const edit: ChangeOp = {
        type: 'update_fields',
        key: 'DEMO-1',
        before: { description: 'Texto.\n\n[contenido no soportado]' },
        after: { description: 'Texto nuevo.' },
      };
      const { change, preview } = await propose([edit]);
      expect(preview.hasConflicts).toBe(true);
      expect(preview.ops[0]!.conflictFields).toEqual(['Descripción con contenido no soportado']);
      const error = await errorOf(engine.apply(change.id, preview.previewHash));
      expect(error.code).toBe('CONFLICT');
      expect(jira.writes).toEqual([]);
    });

    it('editar el título de un issue cuya descripción no se soporta sí se puede', async () => {
      jira.issues.get('DEMO-1')!.description = 'Texto.\n\n[contenido no soportado]';
      const { preview } = await propose([rename]);
      expect(preview.hasConflicts).toBe(false);
    });

    it('un valor largo se corta en la vista previa', async () => {
      jira.issues.get('DEMO-1')!.summary = 'x'.repeat(5000);
      const { preview } = await propose([rename]);
      expect(preview.ops[0]!.rows[0]!.before!.length).toBeLessThan(2100);
    });
  });

  describe('aplicación en curso, interrumpida y sin confirmar', () => {
    const third: ChangeOp = {
      type: 'transition',
      key: 'DEMO-3',
      before: 'To Do',
      after: 'In Progress',
    };

    it('marca el cambio como applying y guarda cada resultado apenas termina la operación', async () => {
      const { change, preview } = await propose([rename, label, third]);
      const seen: string[] = [];
      jira.onWrite = () => {
        const saved = store.require(change.id);
        seen.push(`${saved.status}:${saved.results.map((r) => r.status).join(',')}`);
      };
      const result = await engine.apply(change.id, preview.previewHash);
      // Antes de cada escritura: `applying`, con lo anterior ya guardado y esta en curso.
      expect(seen).toEqual([
        'applying:unconfirmed,pending,pending',
        'applying:applied,unconfirmed,pending',
        'applying:applied,applied,unconfirmed',
      ]);
      expect(result.status).toBe('applied');
      expect(result.results.map((r) => r.status)).toEqual(['applied', 'applied', 'applied']);
    });

    it('un fallo claro deja failed la operación y skipped las siguientes', async () => {
      jira.failWrite = 2;
      const { change, preview } = await propose([rename, label, third]);
      const result = await engine.apply(change.id, preview.previewHash);
      expect(result.status).toBe('partially_applied');
      expect(result.results.map((r) => r.status)).toEqual(['applied', 'failed', 'skipped']);
    });

    it('un fallo ambiguo (red o 5xx) queda sin confirmar, no como rechazo, y detiene el resto', async () => {
      jira.unconfirmedWrite = 2;
      const { change, preview } = await propose([rename, label, third]);
      const result = await engine.apply(change.id, preview.previewHash);
      expect(result.status).toBe('partially_applied');
      expect(result.results.map((r) => r.status)).toEqual(['applied', 'unconfirmed', 'skipped']);
      expect(result.results[1]).toMatchObject({ code: 'JIRA_WRITE_UNCONFIRMED' });
      expect(result.appliedAt).not.toBeNull();
    });

    it('si lo primero queda sin confirmar, igual se puede revisar y deshacer (no es failed)', async () => {
      jira.unconfirmedWrite = 1;
      const { change, preview } = await propose([rename]);
      const result = await engine.apply(change.id, preview.previewHash);
      expect(result.status).toBe('partially_applied');
      expect(result.results[0]!.status).toBe('unconfirmed');
    });

    it('deshacer una operación sin confirmar que sí se aplicó la revierte', async () => {
      jira.unconfirmedWrite = 1;
      const { change, preview } = await propose([rename]);
      await engine.apply(change.id, preview.previewHash);
      // Jira sí la había aplicado aunque no respondió.
      jira.issues.get('DEMO-1')!.summary = 'Título corregido';
      const undone = await engine.undo(change.id);
      expect(undone.status).toBe('undone');
      expect(undone.results[0]).toEqual({ status: 'undone' });
      expect(jira.issues.get('DEMO-1')!.summary).toBe('Título de DEMO-1');
    });

    it('deshacer una que no se aplicó no pisa nada y la deja sin confirmar, con el motivo', async () => {
      jira.unconfirmedWrite = 1;
      const { change, preview } = await propose([rename, label]);
      await engine.apply(change.id, preview.previewHash);
      const result = await engine.undo(change.id);
      expect(result.status).toBe('partially_applied');
      expect(result.results[0]).toMatchObject({ status: 'unconfirmed', code: 'CONFLICT' });
      expect(jira.issues.get('DEMO-1')!.summary).toBe('Título de DEMO-1');
      expect(jira.writes).toEqual(['update DEMO-1']);
    });

    it('un create_issue sin confirmar no se puede deshacer y se deja para revisarlo en Jira', async () => {
      jira.unconfirmedWrite = 1;
      const create: ChangeOp = { type: 'create_issue', draft: { type: 'story', summary: 'Nueva' } };
      const { change, preview } = await propose([create, rename]);
      const applied = await engine.apply(change.id, preview.previewHash);
      expect(applied.results.map((r) => r.status)).toEqual(['unconfirmed', 'skipped']);
      const error = await errorOf(engine.undo(change.id));
      expect(error.code).toBe('NOTHING_TO_UNDO');
    });

    it('al arrancar resuelve un cambio que quedó en applying: lo hecho se conserva y el resto no se intentó', async () => {
      const { change } = await propose([rename, label, third]);
      // Lo que habría quedado guardado si el gateway se corta en medio de la segunda operación.
      store.save(change.id, ['pending'], {
        status: 'applying',
        results: [
          { status: 'applied' },
          { status: 'unconfirmed', message: 'Se estaba aplicando cuando se cortó.' },
          { status: 'pending' },
        ],
      });
      expect(store.require(change.id).status).toBe('applying');
      // Un gateway nuevo sobre la misma base.
      createBacklogEngine({
        store,
        repos: { get: (id) => (id === repo.id ? repo : null) },
        jira: { reader: jira.reader, tasks: jira.tasks },
        now: () => NOW,
      });
      const resolved = store.require(change.id);
      expect(resolved.status).toBe('partially_applied');
      expect(resolved.results.map((r) => r.status)).toEqual(['applied', 'unconfirmed', 'skipped']);
      expect(resolved.appliedAt).not.toBeNull();
    });

    it('al arrancar, un cambio cortado antes de escribir nada queda failed', async () => {
      const { change } = await propose([rename]);
      store.save(change.id, ['pending'], { status: 'applying', results: [{ status: 'pending' }] });
      createBacklogEngine({
        store,
        repos: { get: (id) => (id === repo.id ? repo : null) },
        jira: { reader: jira.reader, tasks: jira.tasks },
        now: () => NOW,
      });
      const resolved = store.require(change.id);
      expect(resolved.status).toBe('failed');
      expect(resolved.appliedAt).toBeNull();
    });

    it('un cambio en applying no se puede aplicar ni descartar', async () => {
      const { change, preview } = await propose([rename]);
      store.save(change.id, ['pending'], { status: 'applying', results: [{ status: 'pending' }] });
      expect((await errorOf(engine.apply(change.id, preview.previewHash))).code).toBe(
        'CHANGE_NOT_PENDING',
      );
      expect((await errorOf(engine.discard(change.id))).code).toBe('CHANGE_NOT_PENDING');
      expect(jira.writes).toEqual([]);
    });
  });

  describe('aplicación parcial', () => {
    it('una falla en la tercera operación deja las dos primeras aplicadas', async () => {
      const third: ChangeOp = {
        type: 'transition',
        key: 'DEMO-3',
        before: 'To Do',
        after: 'In Progress',
      };
      const { change, preview } = await propose([rename, label, third, link]);
      jira.failWrite = 3;
      const result = await engine.apply(change.id, preview.previewHash);
      expect(result.status).toBe('partially_applied');
      expect(result.appliedAt).toBe(NOW.toISOString());
      expect(result.results).toEqual([
        { status: 'applied' },
        { status: 'applied' },
        {
          status: 'failed',
          code: 'JIRA_WRITE_FORBIDDEN',
          message: 'Sin permiso para este cambio.',
        },
        { status: 'skipped' },
      ]);
      // Se detuvo en el primer error: la cuarta ni se intentó.
      expect(jira.writes).toHaveLength(3);
      expect(jira.invalidations).toBe(1);
      // Lo aplicado se puede deshacer, y solo eso.
      const undone = await engine.undo(change.id);
      expect(undone.status).toBe('undone');
      expect(undone.results.map((r) => r.status)).toEqual([
        'undone',
        'undone',
        'failed',
        'skipped',
      ]);
      expect(jira.issues.get('DEMO-1')!.summary).toBe('Título de DEMO-1');
    });

    it('si falla la primera, queda failed, sin fecha de aplicación y sin nada que deshacer', async () => {
      const { change, preview } = await propose([rename, label]);
      jira.failWrite = 1;
      const result = await engine.apply(change.id, preview.previewHash);
      expect(result).toMatchObject({ status: 'failed', appliedAt: null });
      expect((await errorOf(engine.undo(change.id))).code).toBe('CHANGE_NOT_UNDOABLE');
    });

    it('un error que no es de la aplicación no filtra detalles', async () => {
      const { change, preview } = await propose([rename]);
      jira.tasks.updateIssue = async () => {
        throw new Error('detalle interno SECRETO');
      };
      const result = await engine.apply(change.id, preview.previewHash);
      expect(result.results[0]).toEqual({
        status: 'failed',
        code: 'INTERNAL_ERROR',
        message: 'Error interno.',
      });
    });
  });

  describe('deshacer', () => {
    it('deja create_issue como no deshecho, con el issue creado, y deshace el resto', async () => {
      const create: ChangeOp = { type: 'create_issue', draft: { type: 'task', summary: 'Nueva' } };
      const { change, preview } = await propose([create, rename]);
      await engine.apply(change.id, preview.previewHash);
      const undone = await engine.undo(change.id);
      expect(undone.status).toBe('undone');
      expect(undone.results[0]).toEqual({
        status: 'not_undoable',
        createdKey: 'DEMO-101',
        createdUrl: 'https://ejemplo.test/browse/DEMO-101',
      });
      expect(undone.results[1]).toEqual({ status: 'undone' });
      expect(jira.issues.has('DEMO-101')).toBe(true);
    });

    it('un cambio que solo creó issues no se deshace', async () => {
      const create: ChangeOp = { type: 'create_issue', draft: { type: 'task', summary: 'Nueva' } };
      const { change, preview } = await propose([create]);
      await engine.apply(change.id, preview.previewHash);
      expect((await errorOf(engine.undo(change.id))).code).toBe('NOTHING_TO_UNDO');
    });

    it('no pisa lo que alguien editó en Jira después de aplicar', async () => {
      const { change, preview } = await propose([rename, label]);
      await engine.apply(change.id, preview.previewHash);
      jira.issues.get('DEMO-1')!.summary = 'Editado a mano';
      const result = await engine.undo(change.id);
      // DEMO-2 se deshizo; DEMO-1 no, y queda para reintentar.
      expect(result.status).toBe('applied');
      expect(result.results[0]).toMatchObject({ status: 'undo_failed', code: 'CONFLICT' });
      expect(result.results[1]).toEqual({ status: 'undone' });
      expect(jira.issues.get('DEMO-1')!.summary).toBe('Editado a mano');
      // Reintentar tras corregirlo en Jira completa el deshacer.
      jira.issues.get('DEMO-1')!.summary = 'Título corregido';
      expect((await engine.undo(change.id)).status).toBe('undone');
    });

    it('si el issue se crea pero no se puede leer, queda aplicado con su clave y sigue con lo demás', async () => {
      jira.createUnreadable = true;
      const create: ChangeOp = { type: 'create_issue', draft: { type: 'story', summary: 'Nueva' } };
      const { change, preview } = await propose([create, rename]);
      const result = await engine.apply(change.id, preview.previewHash);
      expect(result.status).toBe('applied');
      expect(result.results[0]).toMatchObject({ status: 'applied', createdKey: 'DEMO-101' });
      expect(result.results[0]!.message).toContain('no se pudo leer');
      expect(result.results[1]).toEqual({ status: 'applied' });
      expect(jira.issues.get('DEMO-1')!.summary).toBe('Título corregido');
    });

    it('no quita ni vuelve a poner un vínculo que alguien ya cambió', async () => {
      const { change, preview } = await propose([link]);
      await engine.apply(change.id, preview.previewHash);
      jira.issues.get('DEMO-1')!.links = [];
      const result = await engine.undo(change.id);
      expect(result.results[0]).toMatchObject({ status: 'undo_failed', code: 'CONFLICT' });
      expect(result.results[0]!.message).toContain('ya no existe');
      expect(jira.writes).toEqual(['link DEMO-1 blocks DEMO-3']);
      // Si el vínculo sigue ahí, se quita.
      jira.issues.get('DEMO-1')!.links = [{ type: 'blocks', key: 'DEMO-3' }];
      expect((await engine.undo(change.id)).status).toBe('undone');
      expect(jira.issues.get('DEMO-1')!.links).toEqual([]);
    });

    it('no devuelve un issue que alguien movió de nuevo, ni a un sprint que ya cerró', async () => {
      const move: ChangeOp = {
        type: 'move_to_sprint',
        sprintId: '5',
        keys: ['DEMO-1'],
        before: [{ key: 'DEMO-1', sprintId: '6' }],
      };
      jira.issues.get('DEMO-1')!.sprintIds = ['6'];
      const { change, preview } = await propose([move]);
      await engine.apply(change.id, preview.previewHash);
      // Alguien lo pasó a otro sprint: no se pisa.
      jira.issues.get('DEMO-1')!.sprintIds = ['6'];
      const moved = await engine.undo(change.id);
      expect(moved.results[0]).toMatchObject({ status: 'undo_failed', code: 'CONFLICT' });
      expect(moved.results[0]!.message).toContain('DEMO-1 se movió');
      // Sigue donde lo dejó la operación, pero el sprint de origen se cerró.
      jira.issues.get('DEMO-1')!.sprintIds = ['5'];
      jira.sprints = [sprint('5', 'active'), sprint('6', 'closed')];
      const closed = await engine.undo(change.id);
      expect(closed.results[0]).toMatchObject({ status: 'undo_failed', code: 'CONFLICT' });
      expect(closed.results[0]!.message).toContain('ya no está abierto');
      expect(jira.writes).toEqual(['sprint 5 DEMO-1']);
    });

    it('revierte movimientos y transiciones, y no deshace dos veces', async () => {
      jira.issues.get('DEMO-2')!.sprintIds = ['6'];
      const ops: ChangeOp[] = [
        {
          type: 'move_to_sprint',
          sprintId: '5',
          keys: ['DEMO-1', 'DEMO-2'],
          before: [
            { key: 'DEMO-1', sprintId: null },
            { key: 'DEMO-2', sprintId: '6' },
          ],
        },
        {
          type: 'move_to_backlog',
          keys: ['DEMO-3'],
          before: [{ key: 'DEMO-3', sprintId: null }],
        },
        { type: 'transition', key: 'DEMO-1', before: 'To Do', after: 'In Progress' },
      ];
      const { change, preview } = await propose(ops);
      await engine.apply(change.id, preview.previewHash);
      jira.writes.length = 0;
      await engine.undo(change.id);
      expect(jira.writes).toEqual(['transition DEMO-1 To Do', 'backlog DEMO-1', 'sprint 6 DEMO-2']);
      expect(jira.issues.get('DEMO-1')!.sprintIds).toEqual([]);
      expect(jira.issues.get('DEMO-2')!.sprintIds).toEqual(['6']);
      expect((await errorOf(engine.undo(change.id))).code).toBe('CHANGE_NOT_UNDOABLE');
    });
  });

  describe('permisos y registro', () => {
    it('con writeEnabled en falso no se puede aplicar ni deshacer', async () => {
      writeEnabled = false;
      build();
      const { change, preview } = await propose([rename]);
      expect(preview.writeEnabled).toBe(false);
      const applying = await errorOf(engine.apply(change.id, preview.previewHash));
      expect(applying).toMatchObject({ code: 'WRITE_DISABLED', status: 403 });
      expect((await errorOf(engine.undo(change.id))).code).toBe('WRITE_DISABLED');
      expect(jira.writes).toEqual([]);
    });

    it('sin credenciales de Jira: 503 al ver, aplicar y deshacer', async () => {
      withJira = false;
      build();
      const change = engine.register(input([rename]));
      for (const run of [
        () => engine.preview(change.id),
        () => engine.apply(change.id, 'a'.repeat(64)),
        () => engine.undo(change.id),
      ]) {
        expect(await errorOf(run())).toMatchObject({ code: 'JIRA_NOT_CONFIGURED', status: 503 });
      }
    });

    it('un cambio que no existe da 404', async () => {
      expect((await errorOf(engine.preview(99))).code).toBe('BACKLOG_CHANGE_NOT_FOUND');
    });

    it.each([
      ['repositorio inexistente', { repoId: 999 }, 'REPO_NOT_FOUND'],
      [
        'issue de otro proyecto',
        { ops: [{ ...rename, key: 'OTRO-1' } as ChangeOp] },
        'INVALID_CHANGE_SET',
      ],
      [
        'sprint mal formado',
        {
          ops: [
            { type: 'move_to_sprint', sprintId: '0', keys: ['DEMO-1'], before: [] } as ChangeOp,
          ],
        },
        'INVALID_CHANGE_SET',
      ],
    ])('rechaza registrar: %s', (_name, patch, code) => {
      expect(() => engine.register(input([rename], patch))).toThrowError(
        expect.objectContaining({ code }),
      );
    });

    it('rechaza registrar si el repositorio no tiene Jira vinculado', () => {
      repo = { ...repo, config: defaultRepoConfig() };
      expect(() => engine.register(input([rename]))).toThrowError(
        expect.objectContaining({ code: 'JIRA_NOT_LINKED' }),
      );
    });
  });

  describe('crear en un sprint (ATAL-78)', () => {
    const create: ChangeOp = {
      type: 'create_issue',
      draft: { type: 'story', summary: 'Historia nueva', assigneeId: 'cuenta-2' },
      sprintId: '6',
    };

    it('muestra el sprint y el nombre del responsable, crea y mueve', async () => {
      const { change, preview } = await propose([create]);
      expect(preview.ops[0]!.rows).toEqual(
        expect.arrayContaining([
          { label: 'Responsable', before: null, after: 'Beto Prueba (cuenta-2)' },
          { label: 'Sprint', before: null, after: 'Sprint 6' },
        ]),
      );
      const applied = await engine.apply(change.id, preview.previewHash);
      expect(applied.status).toBe('applied');
      expect(jira.writes).toEqual(['create Historia nueva', 'sprint 6 DEMO-101']);
    });

    it('si no se puede mover, queda aplicado en parte con la clave creada', async () => {
      const { change, preview } = await propose([create]);
      jira.failWrite = 2;
      const applied = await engine.apply(change.id, preview.previewHash);
      expect(applied.status).toBe('partially_applied');
      expect(applied.results[0]).toMatchObject({
        status: 'applied',
        createdKey: 'DEMO-101',
        code: 'CREATED_NOT_MOVED',
      });
      expect(applied.results[0]!.message).toContain('Sin permiso');
    });

    it('si se crea pero no se puede leer, avisa que no se movió', async () => {
      const { change, preview } = await propose([create]);
      jira.createUnreadable = true;
      const applied = await engine.apply(change.id, preview.previewHash);
      expect(applied.status).toBe('partially_applied');
      expect(applied.results[0]!.code).toBe('CREATED_NOT_MOVED');
    });

    it('marca conflicto si el sprint ya se cerró', async () => {
      const { preview } = await propose([{ ...create, sprintId: '3' } as ChangeOp]);
      expect(preview.ops[0]!.conflictFields).toEqual(['El sprint ya no está abierto']);
    });

    it('sin permiso para listar personas, la vista previa muestra el id', async () => {
      jira.noPeople = true;
      const { preview } = await propose([create]);
      expect(preview.ops[0]!.rows).toEqual(
        expect.arrayContaining([{ label: 'Responsable', before: null, after: 'cuenta-2' }]),
      );
    });

    it('rechaza un id de sprint inválido', () => {
      expect(() => engine.register(input([{ ...create, sprintId: '6 or 1' } as ChangeOp]))).toThrow(
        'el sprint no es válido',
      );
    });
  });
});
