import {
  SprintMap,
  SprintMapIssueDetail,
  SprintMapSprintsResponse,
  type Repo,
} from '@atalaya/contracts';
import { apiGet } from '../../api/client';
import { TOOL_ID } from './paths';

const BASE = `/tools/${TOOL_ID}`;

export type RepoRef = Pick<Repo, 'owner' | 'name'>;

const repoQuery = ({ owner, name }: RepoRef) => `repo=${encodeURIComponent(`${owner}/${name}`)}`;
const refreshQuery = (refresh: boolean) => (refresh ? '&refresh=true' : '');

/** Las rutas del mapa del sprint, siempre a través del gateway. Todas son de solo lectura. */
export const sprintMapApi = {
  sprints: (repo: RepoRef, signal?: AbortSignal) =>
    apiGet(`${BASE}/sprints?${repoQuery(repo)}`, SprintMapSprintsResponse, signal),
  /** Con `refresh` el servicio vuelve a leer de Jira; sin él puede entregar su instantánea. */
  map: (repo: RepoRef, sprint: string, refresh: boolean, signal?: AbortSignal) =>
    apiGet(
      `${BASE}/maps?${repoQuery(repo)}&sprint=${encodeURIComponent(sprint)}${refreshQuery(refresh)}`,
      SprintMap,
      signal,
    ),
  issue: (repo: RepoRef, key: string, signal?: AbortSignal) =>
    apiGet(
      `${BASE}/issues/${encodeURIComponent(key)}?${repoQuery(repo)}`,
      SprintMapIssueDetail,
      signal,
    ),
};
