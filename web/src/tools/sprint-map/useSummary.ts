import type { SprintSummaryLatest } from '@atalaya/contracts';
import { useAsync } from '../../hooks/useAsync';
import { sprintMapApi, type RepoRef } from './api';

/**
 * El último resumen del sprint que muestra el mapa. Se vuelve a consultar cuando el mapa se lee de
 * nuevo y con `reload` (al cerrar el diálogo). `latest` es `null` mientras no se conozca el de este
 * sprint: nunca se muestra el de otro.
 */
export function useSummary(repo: RepoRef, sprintId: string | null, readAt: string | null) {
  const key = sprintId === null ? null : `${repo.owner}/${repo.name}#${sprintId}`;
  const { data, error, loading, reload } = useAsync<{
    key: string;
    latest: SprintSummaryLatest;
  } | null>(
    async (signal) =>
      key === null || sprintId === null
        ? null
        : { key, latest: await sprintMapApi.latestSummary(repo, sprintId, signal) },
    [key, readAt],
  );
  const latest = data && data.key === key ? data.latest : null;
  return { latest, error: loading ? null : error, reload };
}
