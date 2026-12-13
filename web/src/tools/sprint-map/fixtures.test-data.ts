import type { SprintMap, SprintMapIssueDetail, SprintMapNode, TaskIssue } from '@atalaya/contracts';
import { fakeGateway, fakeRepo, jsonResponse } from '../../test-gateway';

/** Un sprint inventado y un gateway falso con el repo 1 y la herramienta habilitada. */

export const API = '/api/tools/sprint_map';
export const REPO = 'repo=octo-ejemplo%2Fdemo';
export const MAP_URL = `${API}/maps?${REPO}&sprint=active`;
export const MAP_REFRESH_URL = `${MAP_URL}&refresh=true`;
export const SPRINTS_URL = `${API}/sprints?${REPO}`;
export const latestUrl = (sprintId = '7') => `${API}/summaries/latest?${REPO}&sprint=${sprintId}`;
export const NO_SUMMARY = { summary: null, changed: false, added: [], removed: [] };
export const issueUrl = (key: string) => `${API}/issues/${key}?${REPO}`;

export const minutesAgo = (minutes: number) =>
  new Date(Date.now() - minutes * 60_000).toISOString();

const ana = { id: 'ana', name: 'Ana Pérez', initials: 'AP' };
const beto = { id: 'beto', name: 'Beto Gómez', initials: 'BG' };

const ref = (
  key: string,
  title: string,
  name: string,
  category: 'todo' | 'in_progress' | 'done',
) => ({
  key,
  title,
  url: `https://ejemplo.atlassian.net/browse/${key}`,
  status: { name, category },
});

export function fakeNode(key: string, rest: Partial<SprintMapNode> = {}): SprintMapNode {
  return {
    ...ref(key, `Historia ${key}`, 'To Do', 'todo'),
    external: false,
    phase: 'todo',
    points: 3,
    assignee: ana,
    epic: null,
    blocked: false,
    layer: 0,
    order: 0,
    cycle: null,
    chain: { blockedBy: [], blocking: [] },
    ...rest,
  };
}

/** DEMO-1 (terminada) → DEMO-2 (en curso) → DEMO-3 (bloqueada); DEMO-4 queda lista para empezar. */
export function fakeMap(rest: Partial<SprintMap> = {}): SprintMap {
  return {
    header: {
      sprint: {
        id: '7',
        boardId: '1',
        name: 'Sprint 7',
        state: 'active',
        goal: null,
        startDate: '2026-12-01T12:00:00Z',
        endDate: '2026-12-14T12:00:00Z',
        completeDate: null,
      },
      businessDaysLeft: 5,
      issues: { done: 1, total: 4 },
      points: { done: 3, total: 12 },
      unit: 'points',
    },
    nodes: [
      fakeNode('DEMO-1', {
        ...ref('DEMO-1', 'Leer el repositorio', 'Done', 'done'),
        phase: 'done',
        chain: { blockedBy: [], blocking: ['DEMO-2', 'DEMO-3'] },
      }),
      fakeNode('DEMO-2', {
        ...ref('DEMO-2', 'Servicio de la matriz', 'In Progress', 'in_progress'),
        phase: 'in_progress',
        points: 5,
        layer: 1,
        assignee: beto,
        chain: { blockedBy: ['DEMO-1'], blocking: ['DEMO-3'] },
      }),
      fakeNode('DEMO-3', {
        title: 'Pantalla de la matriz',
        blocked: true,
        layer: 2,
        points: 4,
        chain: { blockedBy: ['DEMO-1', 'DEMO-2'], blocking: [] },
      }),
      fakeNode('DEMO-4', { order: 1, points: null, assignee: null }),
    ],
    edges: [
      { from: 'DEMO-1', to: 'DEMO-2', type: 'blocks', critical: true },
      { from: 'DEMO-2', to: 'DEMO-3', type: 'blocks', critical: true },
      { from: 'DEMO-4', to: 'DEMO-3', type: 'relates', critical: false },
    ],
    layers: [['DEMO-1', 'DEMO-4'], ['DEMO-2'], ['DEMO-3']],
    cycles: [],
    criticalPath: { keys: ['DEMO-1', 'DEMO-2', 'DEMO-3'], total: 12, unit: 'points' },
    risks: {
      bottlenecks: [{ kind: 'issue', key: 'DEMO-2', dependents: ['DEMO-3', 'DEMO-5', 'DEMO-6'] }],
      blockedByNotStarted: [],
      cycles: [],
    },
    actions: {
      blocked: [{ key: 'DEMO-3', blockedBy: ['DEMO-2'] }],
      ready: ['DEMO-4'],
      unestimated: ['DEMO-4'],
      unassigned: ['DEMO-4'],
      recommendation: {
        startKey: 'DEMO-4',
        unblockKey: 'DEMO-2',
        unblockCount: 1,
        text: 'Empezar DEMO-4. Terminar DEMO-2 destraba una historia del camino crítico.',
      },
    },
    warnings: [],
    readAt: minutesAgo(1),
    stale: false,
    ...rest,
  };
}

const issue = (key: string, rest: Partial<TaskIssue> = {}): TaskIssue => ({
  key,
  id: key,
  url: `https://ejemplo.atlassian.net/browse/${key}`,
  summary: `Título completo de ${key}`,
  description: null,
  type: 'story',
  status: { name: 'To Do', category: 'todo' },
  points: 3,
  assignee: { id: 'ana', name: 'Ana Pérez' },
  epicKey: null,
  parentKey: null,
  labels: ['servicio'],
  sprintIds: ['7'],
  links: [],
  createdAt: '2026-12-01T12:00:00Z',
  updatedAt: '2026-12-04T12:00:00Z',
  resolvedAt: null,
  ...rest,
});

export function fakeDetail(
  key: string,
  rest: Partial<SprintMapIssueDetail> = {},
): SprintMapIssueDetail {
  const done = ref('DEMO-1', 'Leer el repositorio', 'Done', 'done');
  const progress = ref('DEMO-2', 'Servicio de la matriz', 'In Progress', 'in_progress');
  const blocked = ref('DEMO-3', 'Pantalla de la matriz', 'To Do', 'todo');
  const byKey: Record<string, SprintMapIssueDetail> = {
    'DEMO-1': {
      issue: issue('DEMO-1', { status: { name: 'Done', category: 'done' } }),
      epic: null,
      sprint: { id: '7', name: 'Sprint 7' },
      blockedBy: [],
      blocking: [progress, blocked],
      readAt: minutesAgo(3),
      stale: false,
    },
    'DEMO-2': {
      issue: issue('DEMO-2', {
        status: { name: 'In Progress', category: 'in_progress' },
        description:
          '**Notas técnicas**\n\nUn servicio.\n\n- [x] Arranca con npm run dev\n- [ ] Tests de extracción\n\n<script>alert(1)</script>',
      }),
      epic: ref('DEMO-9', 'Matriz de trazabilidad', 'To Do', 'todo'),
      sprint: { id: '7', name: 'Sprint 7' },
      blockedBy: [done],
      blocking: [blocked],
      readAt: minutesAgo(3),
      stale: false,
    },
  };
  return { ...(byKey[key] ?? byKey['DEMO-2']!), ...rest };
}

type Routes = NonNullable<Parameters<typeof fakeGateway>[0]>;

export function sprintMapGateway(routes: Routes = {}, settings: object = {}) {
  return fakeGateway({
    'GET /api/repos': () => jsonResponse({ repos: [fakeRepo()] }),
    'GET /api/repos/1': () =>
      jsonResponse({ ...fakeRepo(), toolsResolved: { sprint_map: { enabled: true, settings } } }),
    [`GET ${SPRINTS_URL}`]: () =>
      jsonResponse({
        sprints: [
          { ...fakeMap().header.sprint },
          { ...fakeMap().header.sprint, id: '8', name: 'Sprint 8', state: 'future' },
        ],
        readAt: minutesAgo(1),
        stale: false,
      }),
    [`GET ${latestUrl()}`]: () => jsonResponse(NO_SUMMARY),
    [`GET ${latestUrl('8')}`]: () => jsonResponse(NO_SUMMARY),
    [`GET ${issueUrl('DEMO-1')}`]: () => jsonResponse(fakeDetail('DEMO-1')),
    [`GET ${issueUrl('DEMO-2')}`]: () => jsonResponse(fakeDetail('DEMO-2')),
    ...routes,
  });
}
