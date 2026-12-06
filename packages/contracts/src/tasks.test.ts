import { describe, expect, it } from 'vitest';
import {
  SprintHistory,
  TaskBoard,
  TaskIssue,
  TaskIssueChanges,
  TaskIssueDraft,
  TaskLink,
  TaskQuery,
  TaskSearchResult,
  TaskSprint,
} from './tasks.js';

const issue = {
  key: 'DEMO-1',
  id: '10001',
  url: 'https://ejemplo.test/browse/DEMO-1',
  summary: 'Historia de ejemplo',
  description: null,
  type: 'story',
  status: { name: 'To Do', category: 'todo' },
  points: 3,
  assignee: { id: 'u1', name: 'Persona Ejemplo' },
  epicKey: 'DEMO-10',
  parentKey: null,
  labels: ['ejemplo'],
  sprintIds: ['5'],
  links: [{ type: 'is_blocked_by', key: 'DEMO-2' }],
  createdAt: '2026-03-15T12:00:00.000Z',
  updatedAt: '2026-03-16T09:30:00-03:00',
  resolvedAt: null,
};

const sprint = {
  id: '5',
  boardId: '1',
  name: 'Sprint 5',
  state: 'future',
  goal: null,
  startDate: null,
  endDate: null,
  completeDate: null,
};

const totals = { points: null, issues: 0 };
const history = {
  sprintId: '4',
  name: 'Sprint 4',
  startDate: '2026-03-01T12:00:00Z',
  endDate: '2026-03-14T12:00:00Z',
  completeDate: '2026-03-14T13:00:00Z',
  committed: { points: 8, issues: 3 },
  added: totals,
  removed: totals,
  completed: { points: 5, issues: 2 },
  carriedOver: ['DEMO-3'],
  historyComplete: true,
};

describe('TaskIssue', () => {
  it('acepta un issue completo y uno sin datos opcionales', () => {
    expect(TaskIssue.parse(issue)).toEqual(issue);
    const bare = {
      ...issue,
      points: null,
      assignee: null,
      epicKey: null,
      labels: [],
      sprintIds: [],
      links: [],
    };
    expect(TaskIssue.safeParse(bare).success).toBe(true);
  });

  it.each([
    { key: '' },
    { id: 10001 },
    { url: 'javascript:alert(1)' },
    { type: 'spike' },
    { status: { name: 'To Do', category: 'new' } },
    { points: -1 },
    { points: '3' },
    { assignee: { name: 'sin id' } },
    { sprintIds: [5] },
    { links: [{ type: 'causes', key: 'DEMO-2' }] },
    { createdAt: '15/03/2026' },
    { description: undefined },
  ])('rechaza %o', (field) => {
    expect(TaskIssue.safeParse({ ...issue, ...field }).success).toBe(false);
  });
});

describe('TaskLink, TaskBoard y TaskSprint', () => {
  it.each(['blocks', 'is_blocked_by', 'relates', 'duplicates', 'is_duplicated_by'])(
    'acepta el vínculo %s',
    (type) => {
      expect(TaskLink.safeParse({ type, key: 'DEMO-2' }).success).toBe(true);
    },
  );

  it('acepta tableros scrum y kanban, no otros tipos', () => {
    const board = { id: '1', name: 'Tablero' };
    expect(TaskBoard.safeParse({ ...board, type: 'scrum' }).success).toBe(true);
    expect(TaskBoard.safeParse({ ...board, type: 'kanban' }).success).toBe(true);
    expect(TaskBoard.safeParse({ ...board, type: 'simple' }).success).toBe(false);
    expect(TaskBoard.safeParse({ ...board, id: 1, type: 'scrum' }).success).toBe(false);
  });

  it('un sprint futuro puede no tener fechas; el estado es de la lista', () => {
    expect(TaskSprint.safeParse(sprint).success).toBe(true);
    expect(TaskSprint.safeParse({ ...sprint, state: 'open' }).success).toBe(false);
    expect(TaskSprint.safeParse({ ...sprint, startDate: 'mañana' }).success).toBe(false);
  });
});

describe('SprintHistory', () => {
  it('acepta totales sin puntos y rechaza cantidades inválidas', () => {
    expect(SprintHistory.safeParse(history).success).toBe(true);
    const bad = { ...history, added: { points: 1, issues: 1.5 } };
    expect(SprintHistory.safeParse(bad).success).toBe(false);
    expect(SprintHistory.safeParse({ ...history, historyComplete: undefined }).success).toBe(false);
  });
});

describe('TaskQuery y TaskSearchResult', () => {
  it.each([
    { scope: 'backlog' },
    { scope: 'project', text: 'pagos' },
    { scope: 'sprint', sprintId: '5' },
    { scope: 'keys', keys: ['DEMO-1'] },
  ])('acepta %o', (query) => {
    expect(TaskQuery.safeParse(query).success).toBe(true);
  });

  it.each([
    { scope: 'sprint' },
    { scope: 'keys' },
    { scope: 'keys', keys: [] },
    { scope: 'jql' },
    { scope: 'project', jql: 'project = DEMO' },
  ])('rechaza %o', (query) => {
    expect(TaskQuery.safeParse(query).success).toBe(false);
  });

  it('el total es opcional', () => {
    expect(TaskSearchResult.safeParse({ issues: [issue] }).success).toBe(true);
    expect(TaskSearchResult.safeParse({ issues: [], total: -1 }).success).toBe(false);
  });
});

describe('escritura', () => {
  it('un borrador exige tipo y título', () => {
    expect(TaskIssueDraft.safeParse({ type: 'task', summary: 'Nueva' }).success).toBe(true);
    expect(TaskIssueDraft.safeParse({ type: 'task' }).success).toBe(false);
    expect(TaskIssueDraft.safeParse({ summary: 'Nueva' }).success).toBe(false);
  });

  it('los cambios son parciales y no admiten otros campos', () => {
    expect(TaskIssueChanges.safeParse({ points: null }).success).toBe(true);
    expect(TaskIssueChanges.safeParse({ summary: '' }).success).toBe(false);
    expect(TaskIssueChanges.safeParse({ status: 'Done' }).success).toBe(false);
  });
});
