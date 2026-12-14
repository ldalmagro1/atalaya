import {
  BacklogChangeCreated,
  SprintMap,
  SprintMapEditOptions,
  SprintMapTransitions,
  SprintMapIssueDetail,
  SprintMapIssueList,
  SprintMapSprintsResponse,
  SprintSummaryLatest,
  type Repo,
  type SprintMapChangeRequest,
} from '@atalaya/contracts';
import { apiGet, apiPost } from '../../api/client';
import { TOOL_ID } from './paths';

const BASE = `/tools/${TOOL_ID}`;

export type RepoRef = Pick<Repo, 'owner' | 'name'>;

const repoQuery = ({ owner, name }: RepoRef) => `repo=${encodeURIComponent(`${owner}/${name}`)}`;
const refreshQuery = (refresh: boolean) => (refresh ? '&refresh=true' : '');

/** Los filtros y la página del listado; un texto vacío o `false` no filtra. */
export interface ListQuery {
  status: string;
  assignee: string;
  epic: string;
  sprint: string;
  unestimated: boolean;
  unassigned: boolean;
  blocked: boolean;
  q: string;
  page: number;
}

function listParams({ page, ...filters }: ListQuery): string {
  const params = new URLSearchParams();
  for (const [name, value] of Object.entries(filters)) {
    if (value) params.set(name, String(value));
  }
  if (page > 1) params.set('page', String(page));
  const text = params.toString();
  return text ? `&${text}` : '';
}

/**
 * Las rutas del mapa del sprint, siempre a través del gateway. Ninguna escribe en Jira: `propose`
 * solo registra un cambio pendiente, que se aplica desde la vista previa.
 */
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
  issues: (repo: RepoRef, query: ListQuery, refresh: boolean, signal?: AbortSignal) =>
    apiGet(
      `${BASE}/issues?${repoQuery(repo)}${listParams(query)}${refreshQuery(refresh)}`,
      SprintMapIssueList,
      signal,
    ),
  /** El último resumen guardado del sprint y las historias que entraron o salieron desde entonces. */
  latestSummary: (repo: RepoRef, sprintId: string, signal?: AbortSignal) =>
    apiGet(
      `${BASE}/summaries/latest?${repoQuery(repo)}&sprint=${encodeURIComponent(sprintId)}`,
      SprintSummaryLatest,
      signal,
    ),
  editOptions: (repo: RepoRef, signal?: AbortSignal) =>
    apiGet(`${BASE}/edit-options?${repoQuery(repo)}`, SprintMapEditOptions, signal),
  transitions: (repo: RepoRef, key: string, signal?: AbortSignal) =>
    apiGet(
      `${BASE}/issues/${encodeURIComponent(key)}/transitions?${repoQuery(repo)}`,
      SprintMapTransitions,
      signal,
    ),
  propose: (repo: RepoRef, request: SprintMapChangeRequest) =>
    apiPost(`${BASE}/changes?${repoQuery(repo)}`, BacklogChangeCreated, request),
  issue: (repo: RepoRef, key: string, signal?: AbortSignal) =>
    apiGet(
      `${BASE}/issues/${encodeURIComponent(key)}?${repoQuery(repo)}`,
      SprintMapIssueDetail,
      signal,
    ),
};
