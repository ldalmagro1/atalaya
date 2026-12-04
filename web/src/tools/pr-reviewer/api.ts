import {
  Finding,
  PublishPreviewResponse,
  PublishResponse,
  PullDetailResponse,
  PullInputSizeResponse,
  PullListResponse,
  ReviewDetail,
  ReviewListResponse,
  type BulkFindingsBody,
  type PullInputSizeBody,
  type UpdateFindingBody,
} from '@atalaya/contracts';
import { apiGet, apiPatch, apiPost } from '../../api/client';
import { TOOL_ID } from './paths';

const BASE = `/tools/${TOOL_ID}`;

export interface RepoRef {
  owner: string;
  name: string;
}

const pullsPath = ({ owner, name }: RepoRef) =>
  `${BASE}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}/pulls`;

/** Las rutas del revisor, siempre a través del gateway. Ninguna inicia una revisión. */
export const reviewerApi = {
  pulls: (repo: RepoRef, signal?: AbortSignal) => apiGet(pullsPath(repo), PullListResponse, signal),
  pull: (repo: RepoRef, number: number, signal?: AbortSignal) =>
    apiGet(`${pullsPath(repo)}/${number}`, PullDetailResponse, signal),
  inputSize: (repo: RepoRef, number: number, body: PullInputSizeBody, signal?: AbortSignal) =>
    apiPost(`${pullsPath(repo)}/${number}/input-size`, PullInputSizeResponse, body, signal),
  reviews: ({ owner, name }: RepoRef, signal?: AbortSignal) =>
    apiGet(
      `${BASE}/reviews?repo=${encodeURIComponent(`${owner}/${name}`)}`,
      ReviewListResponse,
      signal,
    ),
  review: (id: number, signal?: AbortSignal) =>
    apiGet(`${BASE}/reviews/${id}`, ReviewDetail, signal),
  updateFinding: (id: number, findingId: number, body: UpdateFindingBody) =>
    apiPatch(`${BASE}/reviews/${id}/findings/${findingId}`, Finding, body),
  bulkFindings: (id: number, body: BulkFindingsBody) =>
    apiPost(`${BASE}/reviews/${id}/findings/bulk`, ReviewDetail, body),
  discardReview: (id: number) => apiPost(`${BASE}/reviews/${id}/discard`, ReviewDetail),
  restoreReview: (id: number) => apiPost(`${BASE}/reviews/${id}/restore`, ReviewDetail),
  publishPreview: (id: number, signal?: AbortSignal) =>
    apiPost(`${BASE}/reviews/${id}/publish/preview`, PublishPreviewResponse, undefined, signal),
  publish: (id: number, previewHash: string) =>
    apiPost(`${BASE}/reviews/${id}/publish`, PublishResponse, { previewHash }),
};
