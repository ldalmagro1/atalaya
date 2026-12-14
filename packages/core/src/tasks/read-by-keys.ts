import type { Cached, RepoConfig, TaskIssue, TaskReadOptions } from '@atalaya/contracts';
import { AppError } from '../lib/errors.js';
import type { CachedTaskReader } from '../jira/cached-reader.js';

const KEYS_PER_SEARCH = 100;

export interface IssuesByKeys {
  issues: Map<string, TaskIssue>;
  reads: Cached<unknown>[];
  /** Alguna clave no se pudo leer: Jira no la tiene o no deja verla. */
  unreadable: boolean;
}

/**
 * Issues sueltos por clave (bloqueos de otro sprint, épicas, vínculos, referencias del código). La
 * búsqueda solo alcanza al proyecto vinculado. Jira rechaza la búsqueda entera si una clave no se
 * puede ver: se parte en mitades hasta aislarla, para que las demás no se queden sin datos.
 */
export async function readIssuesByKeys(
  reader: CachedTaskReader,
  config: RepoConfig,
  keys: string[],
  read: TaskReadOptions,
): Promise<IssuesByKeys> {
  const prefix = `${config.jira?.projectKey}-`;
  const own = [...new Set(keys)]
    .filter((key) => key.startsWith(prefix))
    .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
  const issues = new Map<string, TaskIssue>();
  const reads: Cached<unknown>[] = [];
  let unreadable = false;

  async function search(batch: string[]): Promise<void> {
    try {
      const found = await reader.searchIssues(config, { scope: 'keys', keys: batch }, read);
      reads.push(found);
      for (const issue of found.data.issues) issues.set(issue.key, issue);
    } catch (error) {
      if (!(error instanceof AppError) || error.code !== 'JIRA_QUERY_INVALID') throw error;
      if (batch.length === 1) {
        unreadable = true;
        return;
      }
      const half = Math.ceil(batch.length / 2);
      await search(batch.slice(0, half));
      await search(batch.slice(half));
    }
  }

  for (let from = 0; from < own.length; from += KEYS_PER_SEARCH) {
    await search(own.slice(from, from + KEYS_PER_SEARCH));
  }
  return { issues, reads, unreadable };
}
