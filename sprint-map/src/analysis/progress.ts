import type {
  SprintMapHeader,
  SprintMapPhase,
  SprintMapUnit,
  TaskIssue,
  TaskSprint,
  TaskStatus,
} from '@atalaya/contracts';

const REVIEW = /review|revisi[oó]n/i;

/** Jira no tiene una categoría «en revisión»: se la reconoce por el nombre del estado. */
export function phaseOf(status: TaskStatus): SprintMapPhase {
  if (status.category === 'done') return 'done';
  return REVIEW.test(status.name) ? 'in_review' : status.category;
}

export function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => [...word][0]!.toLocaleUpperCase('es'))
    .join('');
}

const startOfDay = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate());

/**
 * Días de lunes a viernes entre hoy (o el inicio, si todavía no empezó) y el fin, ambos
 * incluidos, en la hora local del equipo. No conoce feriados.
 */
export function businessDaysLeft(sprint: TaskSprint, now: Date): number | null {
  if (sprint.state === 'closed') return 0;
  if (!sprint.endDate) return null;
  const end = startOfDay(new Date(sprint.endDate));
  const start = sprint.startDate ? new Date(sprint.startDate) : now;
  const day = startOfDay(start > now ? start : now);
  let days = 0;
  for (; day <= end; day.setDate(day.getDate() + 1)) {
    if (day.getDay() !== 0 && day.getDay() !== 6) days += 1;
  }
  return days;
}

/** Sin ninguna historia con puntos (o sin el campo), todo se mide por cantidad. */
export function unitOf(issues: TaskIssue[]): SprintMapUnit {
  return issues.some((issue) => issue.points !== null) ? 'points' : 'issues';
}

export function buildHeader(sprint: TaskSprint, issues: TaskIssue[], now: Date): SprintMapHeader {
  const done = issues.filter((issue) => issue.status.category === 'done');
  const sum = (list: TaskIssue[]) => list.reduce((total, issue) => total + (issue.points ?? 0), 0);
  const unit = unitOf(issues);
  return {
    sprint,
    businessDaysLeft: businessDaysLeft(sprint, now),
    issues: { done: done.length, total: issues.length },
    points: unit === 'points' ? { done: sum(done), total: sum(issues) } : null,
    unit,
  };
}
