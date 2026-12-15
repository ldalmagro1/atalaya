import { describe, expect, it } from 'vitest';
import { TraceCoverage, TraceFinding, TraceRow, type TaskIssue } from '@atalaya/contracts';
import { buildMatrix, type MatrixInput } from './matrix.js';
import type { ScannedCommit, ScannedPull } from './scan/scan.js';
import type { StoredRef } from './scan/store.js';

const GITHUB = 'https://github.com/acme/api';
const DONE = { name: 'Listo', category: 'done' } as const;
const TODO = { name: 'Pendiente', category: 'todo' } as const;

function issue(key: string, status: TaskIssue['status'] = TODO): TaskIssue {
  return {
    key,
    id: key,
    url: `https://ejemplo.atlassian.net/browse/${key}`,
    summary: `Requerimiento ${key}`,
    description: null,
    type: 'story',
    status,
    points: null,
    assignee: null,
    epicKey: null,
    parentKey: null,
    labels: [],
    sprintIds: [],
    links: [],
    createdAt: '2026-12-01T00:00:00Z',
    updatedAt: '2026-12-01T00:00:00Z',
    resolvedAt: null,
  };
}

const pull = (
  number: number,
  state: ScannedPull['state'],
  headRef = `rama-${number}`,
  baseRef = 'main',
): ScannedPull => ({
  number,
  title: `PR ${number}`,
  url: `${GITHUB}/pull/${number}`,
  state,
  baseRef,
  headRef,
  headSha: 'f'.repeat(40),
});

const commit = (sha: string, pulls: number[] = []): ScannedCommit => ({
  sha,
  title: `commit ${sha}`,
  url: `${GITHUB}/commit/${sha}`,
  pulls,
});

const ref = (
  issueKey: string,
  type: StoredRef['type'],
  id: string,
  location = 'message',
): StoredRef => ({
  issueKey,
  type,
  id,
  url:
    type === 'test'
      ? `${GITHUB}/blob/main/${id}#L${location.split(':')[1]}`
      : `${GITHUB}/${type}/${id}`,
  location,
});

const testRef = (key: string, line = 3) =>
  ref(key, 'test', 'src/a.test.ts', `src/a.test.ts:${line}`);

function input(change: Partial<MatrixInput> = {}): MatrixInput {
  return {
    issues: [],
    knownKeys: new Set((change.issues ?? []).map((item) => item.key)),
    baseBranch: 'main',
    parents: new Map(),
    ignoreBranches: [],
    refs: [],
    similar: [],
    pulls: [],
    commits: [],
    ...change,
  };
}

const statuses = (rows: TraceRow[]) => Object.fromEntries(rows.map((row) => [row.id, row.status]));

/** Un caso armado a mano con cada estado de la tabla de la historia. */
const example = () =>
  input({
    issues: [
      issue('DEMO-10', DONE),
      issue('DEMO-1', DONE),
      issue('DEMO-2'),
      issue('DEMO-3'),
      issue('DEMO-4'),
    ],
    pulls: [
      pull(1, 'merged', 'demo-1-login'),
      pull(2, 'open', 'demo-3-pagos'),
      pull(3, 'open'),
      pull(4, 'merged'),
      pull(5, 'closed', 'demo-4-intento'),
    ],
    commits: [commit('a1', [1]), commit('a2'), commit('a3', [4]), commit('b1'), commit('b2')],
    refs: [
      ref('DEMO-1', 'pull_request', '1', 'title'),
      ref('DEMO-1', 'pull_request', '1', 'body'),
      testRef('DEMO-1'),
      ref('DEMO-2', 'commit', 'a2'),
      ref('DEMO-3', 'branch', 'demo-3-pagos', 'name'),
      ref('DEMO-3', 'pull_request', '2', 'head_ref'),
      ref('DEMO-4', 'branch', 'demo-4-intento', 'name'),
      ref('DEMO-4', 'pull_request', '5', 'title'),
      testRef('DEMO-99', 9),
    ],
    similar: [{ ...ref('DEMO-2', 'commit', 'b1'), foundKey: 'DEMO_2' }],
  });

describe('buildMatrix', () => {
  it('produce cada estado de la tabla y respeta los contratos', () => {
    const { rows, findings, coverage } = buildMatrix(example());

    expect(statuses(rows)).toEqual({
      'DEMO-1': 'covered',
      'DEMO-2': 'untested',
      'DEMO-3': 'in_progress',
      'DEMO-4': 'not_implemented',
      'DEMO-10': 'not_implemented',
      'pr:3': 'orphan_code',
      'pr:4': 'orphan_code',
      commits: 'orphan_code',
    });
    // Por número, no por texto; después el código sin requerimiento.
    expect(rows.map((row) => row.id)).toEqual([
      'DEMO-1',
      'DEMO-2',
      'DEMO-3',
      'DEMO-4',
      'DEMO-10',
      'pr:3',
      'pr:4',
      'commits',
    ]);
    expect(rows[0]!.issue).toMatchObject({ key: 'DEMO-1', summary: 'Requerimiento DEMO-1' });
    expect(rows[0]!.refs).toEqual([
      {
        type: 'pull_request',
        id: '1',
        url: `${GITHUB}/pull_request/1`,
        label: 'PR 1',
        locations: ['title', 'body'],
        pullState: 'merged',
      },
      expect.objectContaining({ type: 'test', label: 'src/a.test.ts' }),
    ]);

    expect(findings.map((f) => [f.type, f.rowId, f.issueKey])).toEqual([
      ['done_not_implemented', 'DEMO-10', 'DEMO-10'],
      ['implemented_untested', 'DEMO-2', 'DEMO-2'],
      ['code_without_issue', 'pr:3', null],
      ['code_without_issue', 'pr:4', null],
      ['code_without_issue', 'commits', null],
      ['test_unknown_issue', null, 'DEMO-99'],
      ['similar_key', 'DEMO-2', 'DEMO-2'],
    ]);
    expect(findings.at(-1)).toMatchObject({ foundKey: 'DEMO_2' });

    expect(coverage).toEqual({
      percent: 20,
      total: 5,
      byStatus: { covered: 1, untested: 1, in_progress: 1, not_implemented: 2 },
    });
    for (const row of rows) TraceRow.parse(row);
    for (const finding of findings) TraceFinding.parse(finding);
    TraceCoverage.parse(coverage);
  });

  it('agrupa los commits sueltos en una sola fila y da una por cada PR sin issue', () => {
    const { rows } = buildMatrix(example());
    const loose = rows.filter((row) => row.id === 'commits');
    expect(loose).toHaveLength(1);
    expect(loose[0]!.refs.map((item) => item.id)).toEqual(['b1', 'b2']);
    expect(rows.find((row) => row.id === 'pr:3')!.refs).toMatchObject([
      { id: '3', pullState: 'open', locations: [] },
    ]);
  });

  it('una prueba de un issue inexistente es un hallazgo, no una fila', () => {
    const { rows, findings } = buildMatrix(input({ refs: [testRef('DEMO-99')] }));
    expect(rows).toEqual([]);
    expect(findings).toEqual([
      expect.objectContaining({ type: 'test_unknown_issue', issueKey: 'DEMO-99', rowId: null }),
    ]);
  });

  it('la cobertura solo cuenta el alcance y coincide con las filas cubiertas', () => {
    const data = example();
    const { rows, coverage } = buildMatrix({ ...data, issues: [issue('DEMO-1')] });
    expect(coverage).toMatchObject({ percent: 100, total: 1 });
    expect(rows.filter((row) => row.status === 'covered')).toHaveLength(coverage.byStatus.covered);
    expect(buildMatrix({ ...data, issues: [] }).coverage).toMatchObject({
      percent: null,
      total: 0,
    });
  });

  it('suma a cada requerimiento la épica, los puntos y el responsable', () => {
    const story = {
      ...issue('DEMO-1'),
      epicKey: 'DEMO-20',
      points: 5,
      assignee: { id: 'u1', name: 'Ana Ejemplo' },
    };
    const lone = { ...issue('DEMO-2'), epicKey: 'DEMO-21' };
    const { rows } = buildMatrix(
      input({
        issues: [story, lone, issue('DEMO-3')],
        epics: new Map([['DEMO-20', 'Épica de ejemplo']]),
      }),
    );
    expect(rows.map((row) => row.issue)).toMatchObject([
      {
        epic: { key: 'DEMO-20', summary: 'Épica de ejemplo' },
        points: 5,
        assignee: 'Ana Ejemplo',
      },
      // Sin el título de la épica se muestra su key.
      { epic: { key: 'DEMO-21', summary: 'DEMO-21' }, points: null, assignee: null },
      { epic: null, points: null, assignee: null },
    ]);
  });

  it('redondea el porcentaje a un decimal', () => {
    const { coverage } = buildMatrix(
      input({
        issues: [issue('DEMO-1'), issue('DEMO-2'), issue('DEMO-3')],
        refs: [ref('DEMO-1', 'commit', 'a1'), testRef('DEMO-1')],
      }),
    );
    expect(coverage.percent).toBe(33.3);
  });

  it('un PR o commits que nombran un issue fuera del alcance no son huérfanos', () => {
    const { rows } = buildMatrix(
      input({
        knownKeys: new Set(['DEMO-50']),
        pulls: [pull(1, 'merged')],
        commits: [commit('a1', [1]), commit('a2')],
        refs: [ref('DEMO-50', 'pull_request', '1', 'title'), ref('DEMO-50', 'commit', 'a2')],
      }),
    );
    expect(rows).toEqual([]);
  });

  it('un PR que solo nombra un issue inexistente es código sin requerimiento', () => {
    const { rows } = buildMatrix(
      input({ pulls: [pull(1, 'open')], refs: [ref('DEMO-99', 'pull_request', '1', 'title')] }),
    );
    expect(statuses(rows)).toEqual({ 'pr:1': 'orphan_code' });
  });

  it('un PR fusionado en otra rama no cuenta como implementado', () => {
    const { rows } = buildMatrix(
      input({
        issues: [issue('DEMO-1')],
        pulls: [pull(1, 'merged', 'demo-1', 'develop')],
        refs: [ref('DEMO-1', 'pull_request', '1', 'title'), testRef('DEMO-1')],
      }),
    );
    expect(statuses(rows)).toEqual({ 'DEMO-1': 'in_progress' });
  });

  it('una rama con un PR cerrado y otro abierto sigue contando', () => {
    const { rows } = buildMatrix(
      input({
        issues: [issue('DEMO-1')],
        pulls: [pull(1, 'closed', 'demo-1'), pull(2, 'open', 'demo-1')],
        refs: [ref('DEMO-1', 'branch', 'demo-1', 'name')],
      }),
    );
    expect(rows[0]).toMatchObject({ status: 'in_progress' });
  });

  it('con pruebas pero sin código queda sin implementar', () => {
    const { rows } = buildMatrix(input({ issues: [issue('DEMO-1')], refs: [testRef('DEMO-1')] }));
    expect(statuses(rows)).toEqual({ 'DEMO-1': 'not_implemented' });
  });

  it('no repite una key parecida ni la de un PR cerrado', () => {
    const similar = { ...ref('DEMO-1', 'commit', 'a1'), foundKey: 'DEMO_1' };
    const { findings } = buildMatrix(
      input({
        pulls: [pull(5, 'closed')],
        similar: [similar, similar, { ...ref('DEMO-1', 'pull_request', '5'), foundKey: 'DEMO1' }],
      }),
    );
    expect(findings).toEqual([expect.objectContaining({ foundKey: 'DEMO_1', rowId: null })]);
  });

  it('lo que nombra una subtarea cuenta también para su historia', () => {
    const { rows, findings } = buildMatrix(
      input({
        issues: [issue('DEMO-1', DONE)],
        knownKeys: new Set(['DEMO-1', 'DEMO-8']),
        parents: new Map([['DEMO-8', 'DEMO-1']]),
        refs: [ref('DEMO-8', 'commit', 'a1'), testRef('DEMO-8')],
      }),
    );
    expect(statuses(rows)).toEqual({ 'DEMO-1': 'covered' });
    expect(rows[0]!.refs.map((item) => item.type)).toEqual(['commit', 'test']);
    expect(findings).toEqual([]);
  });

  it('no repite un origen que nombra a la subtarea y a su historia', () => {
    const { rows } = buildMatrix(
      input({
        issues: [issue('DEMO-1')],
        knownKeys: new Set(['DEMO-1', 'DEMO-8']),
        parents: new Map([['DEMO-8', 'DEMO-1']]),
        refs: [ref('DEMO-1', 'commit', 'a1'), ref('DEMO-8', 'commit', 'a1')],
      }),
    );
    expect(rows[0]!.refs).toMatchObject([{ id: 'a1', locations: ['message'] }]);
  });

  it('un PR sin ID de una rama ignorada no es código sin requerimiento', () => {
    const { rows } = buildMatrix(
      input({
        ignoreBranches: ['dependabot/**'],
        pulls: [pull(1, 'open', 'dependabot/npm/zod'), pull(2, 'merged', 'otra')],
      }),
    );
    expect(statuses(rows)).toEqual({ 'pr:2': 'orphan_code' });
  });
});
