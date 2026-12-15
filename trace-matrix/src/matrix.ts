import type {
  TaskIssue,
  TraceCoverage,
  TraceFinding,
  TraceRef,
  TraceRow,
  TraceRowStatus,
} from '@atalaya/contracts';
import { matchesAny } from './scan/globs.js';
import type { ScannedCommit, ScannedPull } from './scan/scan.js';
import type { StoredRef, StoredSimilarRef } from './scan/store.js';

/**
 * El cruce de requerimientos, código y pruebas. Función pura: no lee Jira, GitHub ni la base.
 *
 * Un PR cerrado sin fusionar es trabajo descartado: ni él ni su rama cuentan. Un issue que Jira no
 * tiene (p. ej. eliminado) no genera fila.
 */
export interface MatrixInput {
  /** Los requerimientos del alcance. */
  issues: readonly TaskIssue[];
  /** Las keys referenciadas que existen en Jira, estén o no en el alcance. */
  knownKeys: ReadonlySet<string>;
  /** Épicas conocidas: key → título. Una épica que no está se muestra con su key. */
  epics?: ReadonlyMap<string, string>;
  /** Subtarea → su historia: lo que nombra a la subtarea cuenta también para la historia. */
  parents: ReadonlyMap<string, string>;
  /** Ramas que no se recorren: sus PRs no se muestran como código sin requerimiento. */
  ignoreBranches: readonly string[];
  baseBranch: string;
  refs: readonly StoredRef[];
  similar: readonly StoredSimilarRef[];
  pulls: readonly ScannedPull[];
  commits: readonly ScannedCommit[];
}

export interface MatrixResult {
  rows: TraceRow[];
  findings: TraceFinding[];
  coverage: TraceCoverage;
}

/** El id de la fila que agrupa los commits sueltos sin issue. */
export const LOOSE_COMMITS_ROW = 'commits';

const byKey = (a: string, b: string) => a.localeCompare(b, 'en', { numeric: true });

export function buildMatrix(input: MatrixInput): MatrixResult {
  const { issues, knownKeys, parents, ignoreBranches, baseBranch } = input;
  const { refs, similar, pulls, commits } = input;
  const pullsById = new Map(pulls.map((pull) => [String(pull.number), pull]));
  const commitsBySha = new Map(commits.map((commit) => [commit.sha, commit]));

  const liveHeads = new Set(
    pulls.filter((pull) => pull.state !== 'closed').map((pull) => pull.headRef),
  );
  const abandoned = new Set(
    pulls
      .filter((pull) => pull.state === 'closed')
      .map((pull) => pull.headRef)
      .filter((name) => name !== baseBranch && !liveHeads.has(name)),
  );
  const discarded = (ref: StoredRef) =>
    (ref.type === 'pull_request' && pullsById.get(ref.id)?.state === 'closed') ||
    (ref.type === 'branch' && abandoned.has(ref.id));

  function pullRef(pull: ScannedPull, locations: string[]): TraceRef {
    return {
      type: 'pull_request',
      id: String(pull.number),
      url: pull.url,
      label: pull.title,
      locations,
      pullState: pull.state === 'merged' ? 'merged' : 'open',
    };
  }

  function toRef(ref: StoredRef): TraceRef {
    const pull = ref.type === 'pull_request' ? pullsById.get(ref.id) : undefined;
    if (pull) return { ...pullRef(pull, [ref.location]), url: ref.url };
    const label = ref.type === 'commit' ? (commitsBySha.get(ref.id)?.title ?? ref.id) : ref.id;
    return { type: ref.type, id: ref.id, url: ref.url, label, locations: [ref.location] };
  }

  /** Una referencia por origen (en las pruebas, por línea), con todos los lugares donde está. */
  function group(found: readonly StoredRef[]): TraceRef[] {
    const grouped = new Map<string, TraceRef>();
    for (const ref of found) {
      const id = `${ref.type} ${ref.url}`;
      const existing = grouped.get(id);
      if (!existing) grouped.set(id, toRef(ref));
      else if (!existing.locations.includes(ref.location)) existing.locations.push(ref.location);
    }
    return [...grouped.values()];
  }

  const usable = refs.filter((ref) => !discarded(ref));
  const refsByKey = new Map<string, StoredRef[]>();
  const addRef = (key: string, ref: StoredRef) => {
    const list = refsByKey.get(key);
    if (list) list.push(ref);
    else refsByKey.set(key, [ref]);
  };
  for (const ref of usable) {
    addRef(ref.issueKey, ref);
    const parent = parents.get(ref.issueKey);
    if (parent !== undefined) addRef(parent, ref);
  }

  /** Implementado es un commit en la rama base o un PR fusionado en ella. */
  const implemented = (ref: StoredRef) => {
    if (ref.type === 'commit') return true;
    if (ref.type !== 'pull_request') return false;
    const pull = pullsById.get(ref.id);
    return pull?.state === 'merged' && pull.baseRef === baseBranch;
  };

  function statusOf(found: readonly StoredRef[]): TraceRowStatus {
    if (found.some(implemented)) {
      return found.some((ref) => ref.type === 'test') ? 'covered' : 'untested';
    }
    const started = found.some((ref) => ref.type === 'branch' || ref.type === 'pull_request');
    return started ? 'in_progress' : 'not_implemented';
  }

  const rows: TraceRow[] = [...issues]
    .sort((a, b) => byKey(a.key, b.key))
    .map((issue) => {
      const found = refsByKey.get(issue.key) ?? [];
      const { key, url, summary, type, status, sprintIds, points, epicKey } = issue;
      const epic = epicKey ? { key: epicKey, summary: input.epics?.get(epicKey) ?? epicKey } : null;
      return {
        id: key,
        status: statusOf(found),
        issue: {
          key,
          url,
          summary,
          type,
          status,
          sprintIds,
          epic,
          points,
          assignee: issue.assignee?.name ?? null,
        },
        refs: group(found),
      };
    });
  const requirements = [...rows];

  // Código sin requerimiento: una fila por PR (también por lo que digan sus commits) y otra con
  // los commits que no entraron por ningún PR.
  const keysOfSource = new Map<string, string[]>();
  for (const ref of refs) {
    const id = `${ref.type} ${ref.id}`;
    keysOfSource.set(id, [...(keysOfSource.get(id) ?? []), ref.issueKey]);
  }
  const names = (id: string) => (keysOfSource.get(id) ?? []).some((key) => knownKeys.has(key));
  const namedByCommit = new Set(
    commits.filter((commit) => names(`commit ${commit.sha}`)).flatMap((commit) => commit.pulls),
  );
  for (const pull of pulls) {
    if (pull.state === 'closed' || namedByCommit.has(pull.number)) continue;
    if (names(`pull_request ${pull.number}`)) continue;
    if (matchesAny(pull.headRef, ignoreBranches)) continue;
    rows.push({
      id: `pr:${pull.number}`,
      status: 'orphan_code',
      issue: null,
      refs: [pullRef(pull, [])],
    });
  }
  const loose = commits.filter(
    (commit) => commit.pulls.length === 0 && !names(`commit ${commit.sha}`),
  );
  if (loose.length > 0) {
    rows.push({
      id: LOOSE_COMMITS_ROW,
      status: 'orphan_code',
      issue: null,
      refs: loose.map((commit) => ({
        type: 'commit',
        id: commit.sha,
        url: commit.url,
        label: commit.title,
        locations: [],
      })),
    });
  }

  const rowIds = new Set(rows.map((row) => row.id));
  const finding = (
    type: TraceFinding['type'],
    values: Partial<Omit<TraceFinding, 'type'>>,
  ): TraceFinding => ({
    type,
    rowId: null,
    issueKey: null,
    foundKey: null,
    ref: null,
    ...values,
  });
  const ofRow = (type: TraceFinding['type'], row: TraceRow) =>
    finding(type, { rowId: row.id, issueKey: row.issue?.key ?? null });

  const similarSeen = new Set<string>();
  const findings: TraceFinding[] = [
    ...requirements
      .filter(
        (row) =>
          row.issue?.status.category === 'done' &&
          (row.status === 'not_implemented' || row.status === 'in_progress'),
      )
      .map((row) => ofRow('done_not_implemented', row)),
    ...requirements
      .filter((row) => row.status === 'untested')
      .map((row) => ofRow('implemented_untested', row)),
    ...rows
      .filter((row) => row.status === 'orphan_code')
      .map((row) =>
        finding('code_without_issue', {
          rowId: row.id,
          ref: row.id === LOOSE_COMMITS_ROW ? null : row.refs[0]!,
        }),
      ),
    ...usable
      .filter((ref) => ref.type === 'test' && !knownKeys.has(ref.issueKey))
      .map((ref) => finding('test_unknown_issue', { issueKey: ref.issueKey, ref: toRef(ref) })),
    ...similar.flatMap((ref) => {
      const id = `${ref.foundKey} ${ref.type} ${ref.url}`;
      if (discarded(ref) || similarSeen.has(id)) return [];
      similarSeen.add(id);
      return finding('similar_key', {
        rowId: rowIds.has(ref.issueKey) ? ref.issueKey : null,
        issueKey: ref.issueKey,
        foundKey: ref.foundKey,
        ref: toRef(ref),
      });
    }),
  ];

  const byStatus = { covered: 0, untested: 0, in_progress: 0, not_implemented: 0 };
  for (const row of requirements) byStatus[row.status as keyof typeof byStatus] += 1;
  const total = requirements.length;
  const percent = total === 0 ? null : Math.round((byStatus.covered * 1000) / total) / 10;

  return { rows, findings, coverage: { percent, total, byStatus } };
}
