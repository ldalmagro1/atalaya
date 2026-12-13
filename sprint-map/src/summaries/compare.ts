import type { SprintSummaryIssue } from '@atalaya/contracts';
import { compareKeys } from '../analysis/graph.js';

export interface IssueSetChanges {
  changed: boolean;
  added: SprintSummaryIssue[];
  removed: SprintSummaryIssue[];
}

/**
 * Qué historias entraron al sprint o salieron de él desde el resumen. Solo cuenta la clave: un
 * cambio de estado, puntos, responsable o vínculos no cambia el sprint.
 */
export function compareIssueSets(
  saved: SprintSummaryIssue[],
  current: SprintSummaryIssue[],
): IssueSetChanges {
  const before = new Set(saved.map((issue) => issue.key));
  const now = new Set(current.map((issue) => issue.key));
  const byKey = (a: SprintSummaryIssue, b: SprintSummaryIssue) => compareKeys(a.key, b.key);
  const added = current.filter((issue) => !before.has(issue.key)).sort(byKey);
  const removed = saved.filter((issue) => !now.has(issue.key)).sort(byKey);
  return { changed: added.length > 0 || removed.length > 0, added, removed };
}
