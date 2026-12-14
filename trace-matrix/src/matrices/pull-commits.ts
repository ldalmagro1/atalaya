import type { RepoProvider, RepoRef } from '@atalaya/core';
import type { IdMatcher } from '../extract/pattern.js';
import { mapLimit } from '../scan/limit.js';
import type { ScannedPull } from '../scan/scan.js';
import type { StoredRef, StoredSimilarRef } from '../scan/store.js';

/** PRs de los que se leen los commits en una matriz, como mucho; de los demás se avisa. */
export const MAX_PULLS_WITH_COMMITS = 100;
const READ_CONCURRENCY = 5;

export interface PullCommitRefs {
  refs: StoredRef[];
  similar: StoredSimilarRef[];
  /** No se leyeron todos: hay más PRs que el tope o alguno tiene más commits. */
  truncated: boolean;
}

/**
 * Lo que nombran los commits de cada PR, como referencias del PR. Sirve para los que parecen código
 * sin requerimiento: sus commits pueden no estar en la rama base (abiertos o fusionados en otra
 * rama) o no quedar enlazados al PR (*rebase and merge*). La caché de `RepoProvider` evita volver
 * a pedirlos mientras el PR no cambie.
 */
export async function readPullCommitRefs(
  provider: RepoProvider,
  ref: RepoRef,
  matcher: IdMatcher,
  pulls: readonly ScannedPull[],
): Promise<PullCommitRefs> {
  // Los más nuevos primero: son los que más importa resolver si hay más que el tope.
  const newest = [...pulls].sort((a, b) => b.number - a.number);
  let truncated = newest.length > MAX_PULLS_WITH_COMMITS;
  const found = await mapLimit(
    newest.slice(0, MAX_PULLS_WITH_COMMITS),
    READ_CONCURRENCY,
    async (pull) => {
      const commits = await provider.listPullCommits(ref, pull.number, { headSha: pull.headSha });
      if (commits.truncated) truncated = true;
      const messages = commits.items.map((commit) => commit.message).join('\n');
      const source = { type: 'pull_request' as const, id: String(pull.number), url: pull.url };
      const { refs, similar } = matcher.scan(messages, 'commits');
      return {
        refs: refs.map((item) => ({ ...source, ...item })),
        similar: similar.map(({ suggestedKey, ...item }) => ({
          ...source,
          ...item,
          issueKey: suggestedKey,
        })),
      };
    },
  );
  return {
    refs: found.flatMap((item) => item.refs),
    similar: found.flatMap((item) => item.similar),
    truncated,
  };
}
