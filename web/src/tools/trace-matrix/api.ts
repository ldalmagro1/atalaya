import {
  SprintMapSprintsResponse,
  TraceMatrix,
  TraceScan,
  type Repo,
  type TaskSprint,
} from '@atalaya/contracts';
import { apiGet, apiPost } from '../../api/client';
import { TOOL_ID } from './paths';

const BASE = `/tools/${TOOL_ID}`;

export type RepoRef = Pick<Repo, 'owner' | 'name'>;

const fullName = ({ owner, name }: RepoRef) => `${owner}/${name}`;

/**
 * Las rutas de la matriz, siempre a través del gateway. Ninguna escribe en GitHub ni en Jira:
 * `start` solo arma la matriz (y escanea) en el servicio.
 */
export const traceMatrixApi = {
  /** La última matriz guardada, sin escanear nada; `null` si el repositorio nunca se escaneó. */
  latest: (repo: RepoRef, signal?: AbortSignal) =>
    apiGet(
      `${BASE}/matrices/latest?repo=${encodeURIComponent(fullName(repo))}`,
      TraceMatrix.nullable(),
      signal,
    ),
  /** Empieza una matriz; con `refresh` vuelve a escanear y a leer Jira. */
  start: (repo: RepoRef, refresh: boolean) =>
    apiPost(`${BASE}/matrices`, TraceMatrix, { repo: fullName(repo), refresh }),
  get: (id: number, signal?: AbortSignal) => apiGet(`${BASE}/matrices/${id}`, TraceMatrix, signal),
  /** El escaneo de una matriz: de ahí salen la rama y los archivos de prueba. */
  scan: (id: number, signal?: AbortSignal) => apiGet(`${BASE}/scans/${id}`, TraceScan, signal),
  /**
   * Los nombres de los sprints, que la matriz no trae (solo sus ids). Los lee el mapa del sprint a
   * través del gateway; si esa herramienta no está, la pantalla usa «Sprint <id>».
   */
  sprints: async (repo: RepoRef, signal?: AbortSignal): Promise<TaskSprint[]> =>
    (
      await apiGet(
        `/tools/sprint_map/sprints?repo=${encodeURIComponent(fullName(repo))}`,
        SprintMapSprintsResponse,
        signal,
      )
    ).sprints,
};
