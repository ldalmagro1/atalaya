import type {
  TaskIssueType,
  TaskSprint,
  TraceFinding,
  TraceRef,
  TraceRow,
  TraceRowStatus,
} from '@atalaya/contracts';

export const PAGE_SIZE = 10;

/** Nombre de cada tipo en pantalla: ningún texto de la herramienta dice «issue» ni «tarea». */
export const TYPE_LABEL: Record<TaskIssueType, string> = {
  story: 'User Story',
  task: 'Trabajo técnico',
  bug: 'Error',
  epic: 'Épica',
  subtask: 'Subelemento',
  other: 'Otro',
};

export const ALL = 'all';
export const NO_SPRINT = 'none';
export const NO_EPIC = 'none';

export interface Filters {
  q: string;
  status: TraceRowStatus | typeof ALL;
  epic: string;
  sprint: string;
  /** Solo las filas con un hueco: terminadas en Jira sin implementación o sin pruebas. */
  gaps: boolean;
}

export const NO_FILTERS: Filters = { q: '', status: ALL, epic: ALL, sprint: ALL, gaps: false };

export const isFiltered = (filters: Filters) =>
  filters.q.trim() !== '' ||
  filters.status !== ALL ||
  filters.epic !== ALL ||
  filters.sprint !== ALL ||
  filters.gaps;

/** Qué se ve de una fila que no es una User Story. */
export function rowTitle(row: TraceRow, baseBranch: string | null): string {
  if (row.issue) return row.issue.summary;
  if (row.id === 'commits') {
    const count = row.refs.length;
    return `${count} ${count === 1 ? 'commit suelto' : 'commits sueltos'} en ${baseBranch ?? 'la rama base'}`;
  }
  return row.refs[0]?.label ?? row.id;
}

/** «PR #41» de una fila de código sin User Story, o su id. */
export const rowLabel = (row: TraceRow) => row.issue?.key ?? rowIdLabel(row);

function rowIdLabel(row: TraceRow): string {
  if (row.id === 'commits') return 'commits sueltos';
  return row.id.startsWith('pr:') ? `PR #${row.id.slice(3)}` : row.id;
}

export const sprintName = (id: string, sprints: readonly TaskSprint[]) =>
  sprints.find((sprint) => sprint.id === id)?.name ?? `Sprint ${id}`;

export const sprintsOf = (row: TraceRow, sprints: readonly TaskSprint[]): string[] =>
  (row.issue?.sprintIds ?? []).map((id) => sprintName(id, sprints));

/** La línea gris bajo el título: tipo, épica, sprint y, si Jira lo terminó, su estado. */
export function rowMeta(row: TraceRow, sprints: readonly TaskSprint[]): string {
  const { issue } = row;
  if (!issue) {
    return row.id === 'commits' ? 'Commits sin PR ni User Story' : 'Título del PR · sin User Story';
  }
  const names = sprintsOf(row, sprints);
  return [
    TYPE_LABEL[issue.type],
    issue.epic?.summary,
    names.length > 0 ? names.join(', ') : 'Sin sprint',
    issue.status.category === 'done' ? `${issue.status.name} en Jira` : null,
  ]
    .filter(Boolean)
    .join(' · ');
}

const of = (row: TraceRow, type: TraceRef['type']) => row.refs.filter((ref) => ref.type === type);
export const pullsOf = (row: TraceRow) => of(row, 'pull_request');
export const branchesOf = (row: TraceRow) => of(row, 'branch');
export const commitsOf = (row: TraceRow) => of(row, 'commit');
export const testsOf = (row: TraceRow) => of(row, 'test');

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

/** «1 fusionado y 1 abierto», «2 fusionados»… */
function pullStates(pulls: TraceRef[]): string {
  const merged = pulls.filter((pull) => pull.pullState === 'merged').length;
  const open = pulls.length - merged;
  const parts = [
    merged > 0 ? plural(merged, 'fusionado', 'fusionados') : null,
    open > 0 ? plural(open, 'abierto', 'abiertos') : null,
  ].filter(Boolean);
  return parts.join(' y ');
}

export interface Implementation {
  /** «PR #41 · #48»; `null` si no hay PR. */
  title: string | null;
  detail: string;
}

/** Todos los PR de la fila con su estado y los commits que nombran la User Story. */
export function implementation(row: TraceRow): Implementation {
  const pulls = pullsOf(row);
  const commits = commitsOf(row).length;
  const branches = branchesOf(row);
  if (pulls.length > 0) {
    const detail = [pullStates(pulls), commits > 0 ? plural(commits, 'commit', 'commits') : null]
      .filter(Boolean)
      .join(' · ');
    return { title: `PR ${pulls.map((pull) => `#${pull.id}`).join(' · ')}`, detail };
  }
  if (branches.length > 0) {
    return { title: null, detail: `Rama ${branches[0]!.id}, sin PR` };
  }
  if (commits > 0) return { title: null, detail: plural(commits, 'commit', 'commits') };
  return { title: null, detail: 'Sin ramas, commits ni PR' };
}

export interface TestSummary {
  /** El primer archivo de prueba, con su enlace. */
  first: TraceRef | null;
  detail: string;
}

/** Referencias que se parecen a una key de este requerimiento (posibles errores de tipeo). */
export const similarOf = (row: TraceRow, findings: readonly TraceFinding[]) =>
  findings.filter((finding) => finding.type === 'similar_key' && finding.rowId === row.id);

export function tests(row: TraceRow, findings: readonly TraceFinding[]): TestSummary {
  const found = testsOf(row);
  if (found.length > 0) {
    const cases = found.reduce((total, ref) => total + Math.max(1, ref.locations.length), 0);
    return { first: found[0]!, detail: plural(cases, 'caso', 'casos') };
  }
  if (!row.issue) return { first: null, detail: '—' };
  const similar = similarOf(row, findings).length;
  if (similar > 0)
    return { first: null, detail: `Ninguna · ${plural(similar, 'parecida', 'parecidas')}` };
  return {
    first: null,
    detail: row.status === 'not_implemented' ? '—' : 'Ninguna',
  };
}

/** Las filas con un hueco: terminadas en Jira sin implementación o implementadas sin pruebas. */
export function gapRowIds(findings: readonly TraceFinding[]): Set<string> {
  return new Set(
    findings
      .filter(
        (item) => item.type === 'done_not_implemented' || item.type === 'implemented_untested',
      )
      .flatMap((item) => (item.rowId ? [item.rowId] : [])),
  );
}

/** Filtra por búsqueda, estado, épica, sprint y huecos. */
export function filterRows(
  rows: readonly TraceRow[],
  filters: Filters,
  sprints: readonly TaskSprint[],
  baseBranch: string | null,
  gaps: ReadonlySet<string> = new Set(),
): TraceRow[] {
  const query = filters.q.trim().toLowerCase();
  return rows.filter((row) => {
    if (filters.gaps && !gaps.has(row.id)) return false;
    if (filters.status !== ALL && row.status !== filters.status) return false;
    if (filters.epic !== ALL) {
      const epic = row.issue?.epic?.key ?? NO_EPIC;
      if (epic !== filters.epic) return false;
    }
    if (filters.sprint !== ALL) {
      const ids = row.issue?.sprintIds ?? [];
      if (filters.sprint === NO_SPRINT ? ids.length > 0 : !ids.includes(filters.sprint)) {
        return false;
      }
    }
    if (!query) return true;
    const text = [rowLabel(row), rowTitle(row, baseBranch), rowMeta(row, sprints)];
    return text.some((part) => part.toLowerCase().includes(query));
  });
}

export const pageCount = (total: number) => Math.max(1, Math.ceil(total / PAGE_SIZE));

export interface PageInfo {
  rows: TraceRow[];
  /** «Mostrando 1–10 de 27 filas». */
  text: string;
  pages: number;
}

/** La página `page` (desde 1) de `rows` y el texto del pie. */
export function paginate(rows: readonly TraceRow[], page: number): PageInfo {
  const pages = pageCount(rows.length);
  const current = Math.min(Math.max(1, page), pages);
  const from = (current - 1) * PAGE_SIZE;
  const slice = rows.slice(from, from + PAGE_SIZE);
  const text =
    rows.length === 0
      ? '0 filas'
      : `Mostrando ${from + 1}–${from + slice.length} de ${rows.length} filas`;
  return { rows: slice, text, pages };
}

/** Los ids de los estados presentes, para los botones de estado. */
export function statusCounts(rows: readonly TraceRow[]): Record<TraceRowStatus, number> {
  const counts: Record<TraceRowStatus, number> = {
    covered: 0,
    untested: 0,
    in_progress: 0,
    not_implemented: 0,
    orphan_code: 0,
  };
  for (const row of rows) counts[row.status] += 1;
  return counts;
}
