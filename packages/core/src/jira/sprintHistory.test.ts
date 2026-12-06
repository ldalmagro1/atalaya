import { describe, expect, it } from 'vitest';
import type { TaskSprint, TaskStatusCategory } from '@atalaya/contracts';
import {
  computeSprintHistory,
  type ChangeEvent,
  type HistoryIssue,
  type SprintHistoryInput,
} from './sprintHistory.js';

const SPRINT_FIELD = 'customfield_10020';
const POINTS_FIELD = 'customfield_10016';

const sprint: TaskSprint = {
  id: '7',
  boardId: '1',
  name: 'Sprint 7',
  state: 'closed',
  goal: null,
  startDate: '2026-11-02T12:00:00.000Z',
  endDate: '2026-11-16T12:00:00.000Z',
  completeDate: '2026-11-16T12:00:00.000Z',
};

const inSprint = (at: string, from: string, to: string): ChangeEvent => ({
  at,
  items: [{ field: 'Sprint', fieldId: SPRINT_FIELD, from, to }],
});
const points = (at: string, from: string, to: string): ChangeEvent => ({
  at,
  items: [{ field: 'Story point estimate', fieldId: POINTS_FIELD, fromText: from, toText: to }],
});
const status = (at: string, from: string, to: string): ChangeEvent => ({
  at,
  items: [{ field: 'status', fieldId: 'status', fromText: from, toText: to }],
});

function issue(key: string, extra: Partial<HistoryIssue> = {}): HistoryIssue {
  return {
    key,
    points: null,
    statusName: 'To Do',
    statusCategory: 'todo',
    sprintIds: ['7'],
    resolvedAt: null,
    ...extra,
  };
}

const categories = new Map<string, TaskStatusCategory>([
  ['To Do', 'todo'],
  ['In Progress', 'in_progress'],
  ['Done', 'done'],
  ['Listo', 'todo'],
]);

/** Un sprint armado a mano con cambios de sprint y de puntos a mitad del sprint. */
function handMade(): SprintHistoryInput {
  const changelogs = new Map<string, ChangeEvent[] | null>([
    // Comprometido con 3 puntos, re-estimado a 5 durante el sprint y terminado.
    [
      'A-1',
      [
        inSprint('2026-11-01T10:00:00.000Z', '', '7'),
        points('2026-11-10T10:00:00.000Z', '3.0', '5.0'),
        status('2026-11-03T10:00:00.000Z', 'To Do', 'In Progress'),
        status('2026-11-12T10:00:00.000Z', 'In Progress', 'Done'),
      ],
    ],
    // Sumado el día 3 con 2 puntos y terminado.
    [
      'A-2',
      [
        points('2026-10-20T10:00:00.000Z', '', '2.0'),
        inSprint('2026-11-05T10:00:00.000Z', '', '7'),
        status('2026-11-14T10:00:00.000Z', 'To Do', 'Done'),
      ],
    ],
    // Comprometido con 8 puntos y pasado a otro sprint antes del cierre.
    [
      'A-3',
      [
        points('2026-10-20T10:00:00.000Z', '', '8.0'),
        inSprint('2026-10-30T10:00:00.000Z', '', '7'),
        inSprint('2026-11-08T10:00:00.000Z', '7', '8'),
      ],
    ],
    // Sin terminar: al cerrar pasa al sprint 8 y conserva el 7 en su campo.
    [
      'A-4',
      [
        points('2026-10-20T10:00:00.000Z', '', '5.0'),
        inSprint('2026-10-30T10:00:00.000Z', '', '7'),
        inSprint('2026-11-16T12:00:00.000Z', '7', '7, 8'),
      ],
    ],
    // Sin puntos.
    ['A-5', [inSprint('2026-10-30T10:00:00.000Z', '', '7')]],
  ]);
  return {
    sprint,
    issues: [
      issue('A-1', { points: 5, statusName: 'Done', statusCategory: 'done' }),
      issue('A-2', { points: 2, statusName: 'Done', statusCategory: 'done' }),
      issue('A-3', { points: 8, sprintIds: ['8'] }),
      issue('A-4', { points: 5, statusName: 'In Progress', sprintIds: ['7', '8'] }),
      issue('A-5'),
    ],
    changelogs,
    sprintFieldId: SPRINT_FIELD,
    pointsFieldId: POINTS_FIELD,
    doneStatuses: [],
    statusCategories: categories,
  };
}

describe('computeSprintHistory', () => {
  it('calcula comprometido, agregado, quitado, completado y arrastrado de un caso armado a mano', () => {
    const history = computeSprintHistory(handMade());
    expect(history).toEqual({
      sprintId: '7',
      name: 'Sprint 7',
      startDate: sprint.startDate,
      endDate: sprint.endDate,
      completeDate: sprint.completeDate,
      // A-1 (3, puntos del inicio) + A-3 (8) + A-4 (5) + A-5 (0).
      committed: { points: 16, issues: 4 },
      added: { points: 2, issues: 1 },
      removed: { points: 8, issues: 1 },
      // A-1 con los puntos finales (5) y A-2 (2).
      completed: { points: 7, issues: 2 },
      carriedOver: ['A-4', 'A-5'],
      historyComplete: true,
    });
  });

  it('un issue re-estimado cuenta con los puntos del inicio en committed y los finales en completed', () => {
    const input = handMade();
    const only = {
      ...input,
      issues: input.issues.filter((i) => i.key === 'A-1'),
    };
    const history = computeSprintHistory(only);
    expect(history.committed).toEqual({ points: 3, issues: 1 });
    expect(history.completed).toEqual({ points: 5, issues: 1 });
  });

  it('un issue que entra y sale dentro del sprint cuenta como quitado y no como agregado', () => {
    const input = handMade();
    input.issues = [issue('B-1', { points: 3, sprintIds: [] })];
    input.changelogs = new Map([
      [
        'B-1',
        [
          points('2026-10-20T10:00:00.000Z', '', '3.0'),
          inSprint('2026-11-04T10:00:00.000Z', '', '7'),
          inSprint('2026-11-06T10:00:00.000Z', '7', ''),
        ],
      ],
    ]);
    const history = computeSprintHistory(input);
    expect(history.added.issues).toBe(0);
    expect(history.removed).toEqual({ points: 3, issues: 1 });
    expect(history.committed.issues).toBe(0);
  });

  it('un issue que entra exactamente al inicio es comprometido; uno posterior, agregado', () => {
    const input = handMade();
    input.issues = [issue('B-1'), issue('B-2')];
    input.changelogs = new Map([
      ['B-1', [inSprint(sprint.startDate!, '', '7')]],
      ['B-2', [inSprint('2026-11-02T12:00:01.000Z', '', '7')]],
    ]);
    const history = computeSprintHistory(input);
    expect(history.committed.issues).toBe(1);
    expect(history.added.issues).toBe(1);
  });

  it('los totales cuadran: comprometido + agregado - quitado = completado + arrastrado', () => {
    const history = computeSprintHistory(handMade());
    const inClose = history.committed.issues + history.added.issues - history.removed.issues;
    expect(inClose).toBe(history.completed.issues + history.carriedOver.length);
  });

  it('un issue sin terminar que se devolvió al backlog al cerrar cuenta como arrastrado', () => {
    const input = handMade();
    input.issues = [issue('B-1', { sprintIds: [] }), issue('B-2', { sprintIds: ['7'] })];
    input.changelogs = new Map([
      [
        'B-1',
        [
          inSprint('2026-10-30T10:00:00.000Z', '', '7'),
          // Jira lo saca del sprint al cerrarlo, unos segundos después de `completeDate`.
          inSprint('2026-11-16T12:00:30.000Z', '7', ''),
        ],
      ],
      // Sin ningún sprint siguiente: nadie lo sumó a otro sprint.
      ['B-2', [inSprint('2026-10-30T10:00:00.000Z', '', '7')]],
    ]);
    const history = computeSprintHistory(input);
    expect(history.carriedOver).toEqual(['B-1', 'B-2']);
    expect(history.removed.issues).toBe(0);
    expect(history.completed.issues).toBe(0);
  });

  it('un estado histórico que ya no existe en el proyecto deja el sprint incompleto', () => {
    const input = handMade();
    input.issues = [issue('B-1')];
    input.changelogs = new Map([
      [
        'B-1',
        [
          inSprint('2026-10-30T10:00:00.000Z', '', '7'),
          status('2026-11-04T10:00:00.000Z', 'To Do', 'Estado Viejo'),
          status('2026-11-20T10:00:00.000Z', 'Estado Viejo', 'To Do'),
        ],
      ],
    ]);
    const history = computeSprintHistory(input);
    expect(history.historyComplete).toBe(false);
    expect(history.completed.issues).toBe(0);
    expect(computeSprintHistory({ ...input, doneStatuses: ['Estado Viejo'] })).toMatchObject({
      historyComplete: true,
      completed: { issues: 1 },
    });
  });

  it('sin campo de puntos devuelve las cantidades, points en null y historyComplete false', () => {
    const history = computeSprintHistory({ ...handMade(), pointsFieldId: null });
    expect(history.committed).toEqual({ points: null, issues: 4 });
    expect(history.added).toEqual({ points: null, issues: 1 });
    expect(history.removed).toEqual({ points: null, issues: 1 });
    expect(history.completed).toEqual({ points: null, issues: 2 });
    expect(history.carriedOver).toEqual(['A-4', 'A-5']);
    expect(history.historyComplete).toBe(false);
  });

  it('sin historial de un issue lo cuenta con su estado de hoy y marca el sprint incompleto', () => {
    const input = handMade();
    input.changelogs = new Map([...input.changelogs, ['A-1', null]]);
    const history = computeSprintHistory(input);
    expect(history.historyComplete).toBe(false);
    // A-1 sin historial: comprometido y completado con los puntos de hoy.
    expect(history.committed).toEqual({ points: 18, issues: 4 });
    expect(history.completed).toEqual({ points: 7, issues: 2 });
  });

  it('sin historial de ningún issue no falla y deja el sprint incompleto', () => {
    const input = handMade();
    input.changelogs = new Map();
    const history = computeSprintHistory(input);
    expect(history.historyComplete).toBe(false);
    expect(history.committed.issues).toBe(5);
    expect(history.completed.issues).toBe(2);
    expect(history.carriedOver).toEqual(['A-3', 'A-4', 'A-5']);
  });

  it('sin fechas del sprint no calcula por tiempo y marca el sprint incompleto', () => {
    const history = computeSprintHistory({
      ...handMade(),
      sprint: { ...sprint, startDate: null, completeDate: null },
    });
    expect(history.historyComplete).toBe(false);
    expect(history.startDate).toBeNull();
    expect(history.committed.issues).toBe(5);
  });

  it('un estado de doneStatuses cuenta como terminado aunque su categoría no lo sea', () => {
    const input = handMade();
    input.issues = [issue('B-1', { points: 1, statusName: 'Listo' })];
    input.changelogs = new Map([
      [
        'B-1',
        [
          inSprint('2026-10-30T10:00:00.000Z', '', '7'),
          status('2026-11-04T10:00:00.000Z', 'To Do', 'Listo'),
        ],
      ],
    ]);
    expect(computeSprintHistory(input).completed.issues).toBe(0);
    expect(computeSprintHistory({ ...input, doneStatuses: ['Listo'] }).completed.issues).toBe(1);
  });

  it('un issue terminado después del cierre no cuenta como completado', () => {
    const input = handMade();
    input.issues = [issue('B-1', { statusName: 'Done', statusCategory: 'done' })];
    input.changelogs = new Map([
      [
        'B-1',
        [
          inSprint('2026-10-30T10:00:00.000Z', '', '7'),
          status('2026-11-20T10:00:00.000Z', 'In Progress', 'Done'),
        ],
      ],
    ]);
    const history = computeSprintHistory(input);
    expect(history.completed.issues).toBe(0);
    expect(history.committed.issues).toBe(1);
  });
});
