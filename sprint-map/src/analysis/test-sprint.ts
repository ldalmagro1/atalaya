import type { TaskIssue, TaskLink, TaskSprint } from '@atalaya/contracts';

/** Sprints armados a mano para los tests. */

export const sprint: TaskSprint = {
  id: '7',
  boardId: '1',
  name: 'Sprint 7',
  state: 'active',
  goal: null,
  startDate: '2026-12-01T12:00:00Z',
  endDate: '2026-12-14T12:00:00Z',
  completeDate: null,
};

const STATUS = {
  'To Do': 'todo',
  'In Progress': 'in_progress',
  'In Review': 'in_progress',
  Done: 'done',
} as const;

export interface StoryOptions {
  status?: keyof typeof STATUS;
  points?: number | null;
  /** `null`: sin responsable. */
  who?: string | null;
  blocks?: string[];
  blockedBy?: string[];
  relates?: string[];
  type?: TaskIssue['type'];
  epicKey?: string;
}

export function story(key: string, options: StoryOptions = {}): TaskIssue {
  const { status = 'To Do', points = 1, who = 'Ana Pérez' } = options;
  const links = (type: TaskLink['type'], keys: string[] = []) =>
    keys.map((other) => ({ type, key: other }));
  return {
    key,
    id: key,
    url: `https://ejemplo.atlassian.net/browse/${key}`,
    summary: `Historia ${key}`,
    description: null,
    type: options.type ?? 'story',
    status: { name: status, category: STATUS[status] },
    points,
    assignee: who === null ? null : { id: who, name: who },
    epicKey: options.epicKey ?? null,
    parentKey: null,
    labels: [],
    sprintIds: ['7'],
    links: [
      ...links('blocks', options.blocks),
      ...links('is_blocked_by', options.blockedBy),
      ...links('relates', options.relates),
    ],
    createdAt: '2026-12-01T12:00:00Z',
    updatedAt: '2026-12-01T12:00:00Z',
    resolvedAt: null,
  };
}

/** El sprint que muestra el diseño de referencia. */
export const designSprint: TaskIssue[] = [
  story('DEMO-16', { status: 'Done', points: 5, blocks: ['DEMO-63'] }),
  story('DEMO-46', { status: 'Done', points: 5, blocks: ['DEMO-63', 'DEMO-75'] }),
  story('DEMO-49', { status: 'Done', points: 8 }),
  story('DEMO-63', { status: 'In Progress', points: 8, blocks: ['DEMO-64'] }),
  story('DEMO-68', { status: 'Done', points: 5, blocks: ['DEMO-70', 'DEMO-69'] }),
  story('DEMO-75', { status: 'In Progress', points: 8, blocks: ['DEMO-76'] }),
  story('DEMO-64', { points: 5, blocks: ['DEMO-65'] }),
  story('DEMO-70', { status: 'In Review', points: 5, blocks: ['DEMO-71'] }),
  story('DEMO-69', { points: 3 }),
  story('DEMO-76', { points: 8 }),
  story('DEMO-65', { points: 8 }),
  story('DEMO-71', { points: 8, who: null }),
];
