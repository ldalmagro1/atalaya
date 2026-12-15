import type {
  TraceFinding,
  TraceMatrix,
  TraceRef,
  TraceRow,
  TraceRowStatus,
  TraceScan,
} from '@atalaya/contracts';
import { fakeGateway, fakeRepo, jsonResponse } from '../../test-gateway';

/** Una matriz inventada y un gateway falso con el repo 1 y la herramienta habilitada. */

export const API = '/api/tools/trace_matrix';
export const REPO = 'repo=octo-ejemplo%2Fdemo';
export const LATEST_URL = `${API}/matrices/latest?${REPO}`;
export const MATRICES_URL = `${API}/matrices`;
export const PATH = '/repos/1?tool=trace_matrix';

const GITHUB = 'https://github.com/octo-ejemplo/demo';

export const pull = (number: number, pullState: 'open' | 'merged', title = `PR ${number}`) =>
  ({
    type: 'pull_request',
    id: String(number),
    url: `${GITHUB}/pull/${number}`,
    label: title,
    locations: [`PR #${number}`],
    pullState,
  }) satisfies TraceRef;

export const commit = (sha: string, title: string) =>
  ({
    type: 'commit',
    id: sha,
    url: `${GITHUB}/commit/${sha}`,
    label: title,
    locations: [],
  }) satisfies TraceRef;

export const testRef = (path: string, lines: number[]) =>
  ({
    type: 'test',
    id: path,
    url: `${GITHUB}/blob/main/${path}#L${lines[0]}`,
    label: path,
    locations: lines.map((line) => `${path}:${line}`),
  }) satisfies TraceRef;

export function story(
  key: string,
  status: TraceRowStatus,
  refs: TraceRef[] = [],
  rest: Partial<NonNullable<TraceRow['issue']>> = {},
): TraceRow {
  return {
    id: key,
    status,
    issue: {
      key,
      url: `https://ejemplo.atlassian.net/browse/${key}`,
      summary: `Historia ${key}`,
      type: 'story',
      status: { name: 'To Do', category: 'todo' },
      sprintIds: ['7'],
      epic: { key: 'DEMO-100', summary: 'Épica de ejemplo' },
      points: 3,
      assignee: 'Ana Pérez',
      ...rest,
    },
    refs,
  };
}

/** Doce filas: 10 en la primera página y 2 en la segunda. */
export const ROWS: TraceRow[] = [
  story('DEMO-1', 'covered', [pull(10, 'merged'), testRef('src/uno.test.ts', [3, 9])]),
  // Una User Story con dos PR: uno fusionado y otro abierto.
  story('DEMO-2', 'covered', [
    pull(20, 'merged', 'DEMO-2: primera parte'),
    pull(21, 'open', 'DEMO-2: segunda parte'),
    commit('a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2', 'DEMO-2: primer commit'),
    testRef('src/dos.test.ts', [4]),
  ]),
  story('DEMO-3', 'untested', [pull(30, 'merged')]),
  story('DEMO-4', 'untested', [pull(31, 'merged')], { sprintIds: [], epic: null }),
  story('DEMO-5', 'in_progress', [pull(40, 'open')]),
  story('DEMO-6', 'not_implemented'),
  story('DEMO-7', 'not_implemented', [], { status: { name: 'Done', category: 'done' } }),
  story('DEMO-8', 'covered', [pull(11, 'merged'), testRef('src/ocho.test.ts', [2])]),
  story('DEMO-9', 'covered', [pull(12, 'merged'), testRef('src/nueve.test.ts', [2])]),
  story('DEMO-10', 'covered', [pull(13, 'merged'), testRef('src/diez.test.ts', [2])]),
  story('DEMO-11', 'covered', [pull(14, 'merged'), testRef('src/once.test.ts', [2])]),
  {
    id: 'pr:50',
    status: 'orphan_code',
    issue: null,
    refs: [{ ...pull(50, 'merged', 'Ajustar el CI'), locations: [] }],
  },
];

const similar: TraceFinding = {
  type: 'similar_key',
  rowId: 'DEMO-3',
  issueKey: 'DEMO-3',
  foundKey: 'DMO-3',
  ref: testRef('src/tres.test.ts', [7]),
};

const FINDINGS: TraceFinding[] = [
  { type: 'done_not_implemented', rowId: 'DEMO-7', issueKey: 'DEMO-7', foundKey: null, ref: null },
  ...['DEMO-3', 'DEMO-4'].map((key): TraceFinding => ({
    type: 'implemented_untested',
    rowId: key,
    issueKey: key,
    foundKey: null,
    ref: null,
  })),
  {
    type: 'code_without_issue',
    rowId: 'pr:50',
    issueKey: null,
    foundKey: null,
    ref: ROWS[11]!.refs[0]!,
  },
  {
    type: 'test_unknown_issue',
    rowId: null,
    issueKey: 'DEMO-99',
    foundKey: null,
    ref: testRef('src/otra.test.ts', [5]),
  },
  similar,
];

const count = (status: TraceRowStatus) => ROWS.filter((row) => row.status === status).length;

export function fakeMatrix(
  rest: Partial<Extract<TraceMatrix, { status: 'done' }>> = {},
): Extract<TraceMatrix, { status: 'done' }> {
  return {
    status: 'done',
    matrixId: 1,
    repo: 'octo-ejemplo/demo',
    startedAt: '2026-12-15T10:00:00.000Z',
    scope: { types: ['story', 'task', 'bug'], sprintId: null },
    finishedAt: '2026-12-15T10:00:05.000Z',
    scanId: 1,
    scannedAt: '2026-12-15T10:00:00.000Z',
    issuesReadAt: '2026-12-15T10:00:01.000Z',
    previousPercent: 30,
    stale: false,
    coverage: {
      percent: 41.7,
      total: 11,
      byStatus: {
        covered: count('covered'),
        untested: count('untested'),
        in_progress: count('in_progress'),
        not_implemented: count('not_implemented'),
      },
    },
    rows: ROWS,
    findings: FINDINGS,
    warnings: [],
    ...rest,
  };
}

export const fakeScan = (): TraceScan => ({
  status: 'done',
  scanId: 1,
  repo: 'octo-ejemplo/demo',
  startedAt: '2026-12-15T10:00:00.000Z',
  summary: {
    scanId: 1,
    repo: 'octo-ejemplo/demo',
    baseBranch: 'main',
    headSha: 'f'.repeat(40),
    scannedAt: '2026-12-15T10:00:00.000Z',
    refs: { branch: 1, commit: 2, pull_request: 3, test: 4 },
    issues: 11,
    similarRefs: 1,
    testFiles: 38,
    warnings: [],
  },
});

type Routes = Parameters<typeof fakeGateway>[0];

export function traceMatrixGateway(routes: Routes = {}) {
  return fakeGateway({
    'GET /api/repos': () => jsonResponse({ repos: [fakeRepo()] }),
    'GET /api/repos/1': () =>
      jsonResponse({
        ...fakeRepo(),
        toolsResolved: { trace_matrix: { enabled: true, settings: {} } },
      }),
    [`GET ${LATEST_URL}`]: () => jsonResponse(fakeMatrix()),
    [`GET ${API}/scans/1`]: () => jsonResponse(fakeScan()),
    [`GET /api/tools/sprint_map/sprints?${REPO}`]: () =>
      jsonResponse({
        sprints: [
          {
            id: '7',
            boardId: '1',
            name: 'Sprint 7',
            state: 'active',
            goal: null,
            startDate: null,
            endDate: null,
            completeDate: null,
          },
        ],
        readAt: '2026-12-15T10:00:00.000Z',
        stale: false,
      }),
    ...routes,
  });
}
