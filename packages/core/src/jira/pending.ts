import { AppError } from '../lib/errors.js';
import type { TaskProvider } from '../tasks/types.js';

/** Operaciones de `TaskProvider` que Jira todavía no implementa, con la historia que las trae. */
const PENDING = {
  searchIssues: 'ATAL-46',
  getIssue: 'ATAL-46',
  listSprints: 'ATAL-47',
  getSprintIssues: 'ATAL-47',
  getSprintHistory: 'ATAL-47',
  createIssue: 'ATAL-49',
  updateIssue: 'ATAL-49',
  createLink: 'ATAL-49',
  deleteLink: 'ATAL-49',
  moveIssuesToSprint: 'ATAL-49',
  moveIssuesToBacklog: 'ATAL-49',
  transitionIssue: 'ATAL-49',
} as const satisfies Partial<Record<keyof TaskProvider, string>>;

export type PendingOperations = Pick<TaskProvider, keyof typeof PENDING>;

/** Cada operación pendiente falla sin llamar a Jira. */
export function pendingOperations(): PendingOperations {
  const entries = Object.entries(PENDING).map(([operation, story]) => [
    operation,
    () =>
      Promise.reject(
        new AppError(
          'TASK_OPERATION_NOT_AVAILABLE',
          `La operación ${operation} todavía no está disponible (llega con ${story}).`,
          501,
        ),
      ),
  ]);
  return Object.fromEntries(entries) as PendingOperations;
}
