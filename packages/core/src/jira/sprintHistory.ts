import type {
  SprintHistory,
  SprintTotals,
  TaskSprint,
  TaskStatusCategory,
} from '@atalaya/contracts';

/**
 * Cálculo puro de lo comprometido, agregado, quitado, completado y arrastrado de un sprint
 * cerrado. No llama a Jira ni lee la hora: recibe los issues del sprint y el historial de
 * cambios ya leído. Las reglas están en `packages/core/README.md`.
 */

/** Un cambio de un campo dentro de una entrada del historial de un issue. */
export interface ChangeItem {
  field: string;
  fieldId?: string | null;
  from?: string | null;
  to?: string | null;
  fromText?: string | null;
  toText?: string | null;
}

/** Una entrada del historial de un issue; `at` en ISO 8601. */
export interface ChangeEvent {
  at: string;
  items: ChangeItem[];
}

/** El issue tal como está hoy. */
export interface HistoryIssue {
  key: string;
  points: number | null;
  statusName: string;
  statusCategory: TaskStatusCategory;
  sprintIds: string[];
  resolvedAt: string | null;
}

export interface SprintHistoryInput {
  sprint: TaskSprint;
  /** Issues que pertenecen o pertenecieron al sprint. */
  issues: HistoryIssue[];
  /** Historial por clave, de más viejo a más nuevo; `null` si no se pudo leer. */
  changelogs: ReadonlyMap<string, ChangeEvent[] | null>;
  sprintFieldId: string | null;
  /** Sin este campo los puntos no se calculan. */
  pointsFieldId: string | null;
  doneStatuses: readonly string[];
  /** Categoría de cada estado del proyecto, por nombre. */
  statusCategories: ReadonlyMap<string, TaskStatusCategory>;
}

/** Jira mueve los issues sin terminar al sprint siguiente al cerrar: se tolera este desfase. */
export const CLOSE_TOLERANCE_MS = 60_000;

const parseIds = (value: string | null | undefined): Set<string> =>
  new Set((value ?? '').split(/[\s,]+/).filter(Boolean));

function parsePoints(value: string | null | undefined): number | null {
  if (value === null || value === undefined || value.trim() === '') return null;
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? number : null;
}

interface Timeline {
  members(at: number): Set<string>;
  /** Hubo alguna entrada al sprint después de `after` y hasta `until`. */
  joinedBetween(id: string, after: number, until: number): boolean;
  points(at: number): number | null;
  statusName(at: number): string;
  /** Se agregó un sprint nuevo a partir de `from`. */
  movedOnAfter(id: string, from: number): boolean;
}

function buildTimeline(
  issue: HistoryIssue,
  events: ChangeEvent[],
  sprintFieldId: string | null,
  pointsFieldId: string | null,
): Timeline {
  const sorted = events
    .map((event) => ({ at: Date.parse(event.at), items: event.items }))
    .filter((event) => Number.isFinite(event.at))
    .sort((a, b) => a.at - b.at);
  const sprintChanges: { at: number; from: Set<string>; to: Set<string> }[] = [];
  const pointChanges: { at: number; from: number | null; to: number | null }[] = [];
  const statusChanges: { at: number; from: string; to: string }[] = [];
  for (const { at, items } of sorted) {
    for (const item of items) {
      if (item.field === 'Sprint' || (sprintFieldId && item.fieldId === sprintFieldId)) {
        sprintChanges.push({ at, from: parseIds(item.from), to: parseIds(item.to) });
      } else if (pointsFieldId && item.fieldId === pointsFieldId) {
        pointChanges.push({
          at,
          from: parsePoints(item.fromText),
          to: parsePoints(item.toText),
        });
      } else if (item.field === 'status') {
        statusChanges.push({ at, from: item.fromText ?? '', to: item.toText ?? '' });
      }
    }
  }
  return {
    members(at) {
      let current = sprintChanges[0] ? sprintChanges[0].from : new Set(issue.sprintIds);
      for (const change of sprintChanges) if (change.at <= at) current = change.to;
      return current;
    },
    joinedBetween(id, after, until) {
      return sprintChanges.some(
        (change) =>
          change.at > after && change.at <= until && change.to.has(id) && !change.from.has(id),
      );
    },
    points(at) {
      let value = pointChanges[0] ? pointChanges[0].from : issue.points;
      for (const change of pointChanges) if (change.at <= at) value = change.to;
      return value;
    },
    statusName(at) {
      let name = statusChanges[0] ? statusChanges[0].from : issue.statusName;
      for (const change of statusChanges) if (change.at <= at) name = change.to;
      return name;
    },
    movedOnAfter(id, from) {
      return sprintChanges.some(
        (change) =>
          change.at >= from &&
          [...change.to].some((other) => other !== id && !change.from.has(other)),
      );
    },
  };
}

const empty = (): { issues: number; points: number } => ({ issues: 0, points: 0 });

function totals(sum: { issues: number; points: number }, pointsAvailable: boolean): SprintTotals {
  return { issues: sum.issues, points: pointsAvailable ? sum.points : null };
}

export function computeSprintHistory(input: SprintHistoryInput): SprintHistory {
  const { sprint, issues, sprintFieldId, pointsFieldId } = input;
  const start = sprint.startDate ? Date.parse(sprint.startDate) : Number.NaN;
  const close = sprint.completeDate ? Date.parse(sprint.completeDate) : Number.NaN;
  const hasDates = Number.isFinite(start) && Number.isFinite(close);
  const pointsAvailable = pointsFieldId !== null;

  const committed = empty();
  const added = empty();
  const removed = empty();
  const completed = empty();
  const carriedOver: string[] = [];
  let complete = hasDates && pointsAvailable;

  const isDone = (name: string, issue: HistoryIssue): boolean => {
    if (input.doneStatuses.includes(name)) return true;
    const category =
      input.statusCategories.get(name) ?? (name === issue.statusName ? issue.statusCategory : null);
    return category === 'done';
  };
  const add = (sum: { issues: number; points: number }, points: number | null) => {
    sum.issues += 1;
    sum.points += points ?? 0;
  };

  for (const issue of issues) {
    const events = input.changelogs.get(issue.key) ?? null;
    if (!hasDates || events === null) {
      // Sin historial no se sabe cuándo entró ni qué valía: se cuenta como comprometido con su
      // estado de hoy y el resultado queda marcado como incompleto.
      complete = false;
      add(committed, issue.points);
      const doneNow =
        issue.statusCategory === 'done' &&
        (!hasDates || issue.resolvedAt === null || Date.parse(issue.resolvedAt) <= close);
      if (doneNow) add(completed, issue.points);
      else if (issue.sprintIds.some((id) => id !== sprint.id)) carriedOver.push(issue.key);
      continue;
    }
    const timeline = buildTimeline(issue, events, sprintFieldId, pointsFieldId);
    const inStart = timeline.members(start).has(sprint.id);
    const inClose = timeline.members(close).has(sprint.id);
    if (inStart) add(committed, timeline.points(start));
    if (!inStart && inClose) add(added, timeline.points(close));
    if (!inClose && (inStart || timeline.joinedBetween(sprint.id, start, close))) {
      add(removed, timeline.points(close));
    }
    if (!inClose) continue;
    const done = isDone(timeline.statusName(close), issue);
    if (done) add(completed, timeline.points(close));
    else if (timeline.movedOnAfter(sprint.id, close - CLOSE_TOLERANCE_MS)) {
      carriedOver.push(issue.key);
    }
  }

  return {
    sprintId: sprint.id,
    name: sprint.name,
    startDate: sprint.startDate,
    endDate: sprint.endDate,
    completeDate: sprint.completeDate,
    committed: totals(committed, pointsAvailable),
    added: totals(added, pointsAvailable),
    removed: totals(removed, pointsAvailable),
    completed: totals(completed, pointsAvailable),
    carriedOver: carriedOver.sort(),
    historyComplete: complete,
  };
}
