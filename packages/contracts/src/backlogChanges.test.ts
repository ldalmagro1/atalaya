import { describe, expect, it } from 'vitest';
import {
  ApplyChangeBody,
  BacklogChange,
  ChangePreview,
  ChangeSetInput,
  MAX_CHANGE_OPS,
} from './backlogChanges.js';

const hash = 'a'.repeat(64);

const update = {
  type: 'update_fields',
  key: 'DEMO-1',
  before: { summary: 'Título viejo' },
  after: { summary: 'Título nuevo' },
};

const input = {
  repoId: 1,
  originTool: 'linter',
  title: 'Reescribir títulos',
  ops: [update],
};

describe('ChangeSetInput', () => {
  it('acepta las siete operaciones', () => {
    const ops = [
      { type: 'create_issue', draft: { type: 'story', summary: 'Nueva' } },
      update,
      { type: 'add_link', key: 'DEMO-1', link: { type: 'blocks', key: 'DEMO-2' } },
      { type: 'remove_link', key: 'DEMO-1', link: { type: 'relates', key: 'DEMO-3' } },
      {
        type: 'move_to_sprint',
        sprintId: '5',
        keys: ['DEMO-1'],
        before: [{ key: 'DEMO-1', sprintId: null }],
      },
      {
        type: 'move_to_backlog',
        keys: ['DEMO-2'],
        before: [{ key: 'DEMO-2', sprintId: '4' }],
      },
      { type: 'transition', key: 'DEMO-1', before: 'To Do', after: 'In Progress' },
    ];
    expect(ChangeSetInput.safeParse({ ...input, ops }).success).toBe(true);
  });

  it.each([
    ['sin operaciones', { ops: [] }],
    ['más del tope', { ops: Array.from({ length: MAX_CHANGE_OPS + 1 }, () => update) }],
    ['tipo desconocido', { ops: [{ type: 'delete_issue', key: 'DEMO-1' }] }],
    ['campo de más en la operación', { ops: [{ ...update, extra: 1 }] }],
    ['campo de más en el conjunto', { extra: 1 }],
    ['título vacío', { title: '' }],
    ['herramienta con mayúsculas', { originTool: 'Linter' }],
    ['repositorio inválido', { repoId: 0 }],
  ])('rechaza %s', (_name, patch) => {
    expect(ChangeSetInput.safeParse({ ...input, ...patch }).success).toBe(false);
  });

  it('exige que before y after toquen los mismos campos, y alguno', () => {
    const bad = [
      { ...update, before: { summary: 'a' }, after: { description: 'b' } },
      { ...update, before: {}, after: {} },
      { ...update, before: { summary: 'a', points: 1 }, after: { summary: 'b' } },
    ];
    for (const op of bad) {
      expect(ChangeSetInput.safeParse({ ...input, ops: [op] }).success).toBe(false);
    }
  });

  it('exige un before por cada clave movida, sin repetidos', () => {
    const move = {
      type: 'move_to_backlog',
      keys: ['DEMO-1', 'DEMO-2'],
      before: [{ key: 'DEMO-1', sprintId: '4' }],
    };
    expect(ChangeSetInput.safeParse({ ...input, ops: [move] }).success).toBe(false);
    const placement = { key: 'DEMO-1', sprintId: '4' };
    const repeated = { ...move, keys: ['DEMO-1', 'DEMO-1'], before: [placement, placement] };
    expect(ChangeSetInput.safeParse({ ...input, ops: [repeated] }).success).toBe(false);
  });

  it('no deja escribir un campo que no se puede editar', () => {
    const op = { ...update, before: { status: 'x' }, after: { status: 'y' } };
    expect(ChangeSetInput.safeParse({ ...input, ops: [op] }).success).toBe(false);
  });
});

describe('registros y respuestas', () => {
  const record = {
    id: 1,
    repoId: 1,
    originTool: 'linter',
    title: 'Reescribir títulos',
    summary: 'Corrige el título de DEMO-1 para que diga lo que entrega.',
    status: 'partially_applied',
    ops: [update],
    results: [{ status: 'failed', code: 'JIRA_FORBIDDEN', message: 'Sin permiso.' }],
    createdAt: '2026-12-06T12:00:00.000Z',
    appliedAt: '2026-12-06T12:05:00-03:00',
    undoneAt: null,
  };

  it('el resumen de quien propone es opcional, no vacío y acotado', () => {
    expect(ChangeSetInput.safeParse({ ...input, summary: 'Corrige el título.' }).success).toBe(
      true,
    );
    expect(ChangeSetInput.safeParse(input).success).toBe(true);
    expect(ChangeSetInput.safeParse({ ...input, summary: '   ' }).success).toBe(false);
    expect(ChangeSetInput.safeParse({ ...input, summary: 'x'.repeat(1001) }).success).toBe(false);
  });

  it('BacklogChange acepta un registro y rechaza un estado desconocido', () => {
    expect(BacklogChange.safeParse(record).success).toBe(true);
    expect(BacklogChange.safeParse({ ...record, status: 'applying' }).success).toBe(true);
    expect(BacklogChange.safeParse({ ...record, status: 'otro' }).success).toBe(false);
  });

  it('el issue creado lleva una URL http(s)', () => {
    const created = { status: 'applied', createdKey: 'DEMO-9' };
    const url = 'https://ejemplo.test/browse/DEMO-9';
    const ok = { ...record, results: [{ ...created, createdUrl: url }] };
    const bad = { ...record, results: [{ ...created, createdUrl: 'javascript:alert(1)' }] };
    expect(BacklogChange.safeParse(ok).success).toBe(true);
    expect(BacklogChange.safeParse(bad).success).toBe(false);
  });

  it('ApplyChangeBody exige un hash SHA-256 en hexadecimal', () => {
    expect(ApplyChangeBody.safeParse({ previewHash: hash }).success).toBe(true);
    expect(ApplyChangeBody.safeParse({ previewHash: 'abc' }).success).toBe(false);
    expect(ApplyChangeBody.safeParse({}).success).toBe(false);
  });

  it('ChangePreview acepta una vista previa con filas y conflictos', () => {
    const preview = {
      id: 1,
      repoId: 1,
      originTool: 'linter',
      title: 'Reescribir títulos',
      summary: null,
      status: 'pending',
      ops: [
        {
          index: 0,
          type: 'update_fields',
          title: 'Editar DEMO-1',
          keys: ['DEMO-1'],
          rows: [{ label: 'Título', before: 'Título viejo', after: 'Título nuevo' }],
          conflictFields: ['summary'],
        },
      ],
      hasConflicts: true,
      writeEnabled: true,
      previewHash: hash,
    };
    expect(ChangePreview.safeParse(preview).success).toBe(true);
  });
});
