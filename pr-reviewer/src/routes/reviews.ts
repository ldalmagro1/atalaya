import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import {
  BulkFindingsBody,
  RepoName,
  RepoOwner,
  UpdateFindingBody,
  type Finding,
  type ReviewDetail,
  type ReviewListResponse,
} from '@atalaya/contracts';
import { AppError } from '@atalaya/core';
import { publishInProgress } from '../reviews/publish.js';
import type { ReviewStore } from '../reviews/store.js';

const id = z.coerce.number().int().positive();
const ReviewParams = z.object({ id });
const FindingParams = z.object({ id, fid: id });
const ListQuery = z.object({
  repo: z
    .string()
    .transform((value) => value.split('/'))
    .pipe(z.tuple([RepoOwner, RepoName])),
});

const findingNotFound = (findingId: number) =>
  new AppError('FINDING_NOT_FOUND', `La revisión no tiene el hallazgo ${findingId}.`, 404);

export interface ReviewRoutesOptions {
  store: ReviewStore;
  /** Mientras una revisión se publica no se puede cambiar ni borrar. */
  isPublishing: (reviewId: number) => boolean;
}

/** Los borradores para la web (vía el proxy del gateway). Ninguna ruta inicia una revisión. */
export const reviewRoutes: FastifyPluginAsync<ReviewRoutesOptions> = async (
  app,
  { store, isPublishing },
) => {
  const find = (reviewId: number): ReviewDetail => {
    const review = store.get(reviewId);
    if (!review) throw new AppError('REVIEW_NOT_FOUND', `No existe la revisión ${reviewId}.`, 404);
    return review;
  };

  const findIdle = (reviewId: number): ReviewDetail => {
    const review = find(reviewId);
    if (isPublishing(reviewId)) throw publishInProgress();
    return review;
  };

  const findDraft = (reviewId: number): ReviewDetail => {
    const review = findIdle(reviewId);
    if (review.status !== 'draft') {
      throw new AppError(
        'REVIEW_NOT_DRAFT',
        review.status === 'discarded'
          ? 'La revisión está descartada: restáurela para cambiar sus hallazgos.'
          : 'La revisión ya se publicó: sus hallazgos no se pueden cambiar.',
        409,
      );
    }
    return review;
  };

  app.get('/reviews', async (request): Promise<ReviewListResponse> => {
    const [owner, name] = ListQuery.parse(request.query).repo;
    return { reviews: store.list({ owner, name }) };
  });

  app.get('/reviews/:id', async (request) => find(ReviewParams.parse(request.params).id));

  app.patch('/reviews/:id/findings/:fid', async (request): Promise<Finding> => {
    const params = FindingParams.parse(request.params);
    const changes = UpdateFindingBody.parse(request.body);
    findDraft(params.id);
    if (!store.getFinding(params.id, params.fid)) throw findingNotFound(params.fid);
    store.updateFinding(params.id, params.fid, changes);
    return store.getFinding(params.id, params.fid)!;
  });

  app.post('/reviews/:id/findings/bulk', async (request) => {
    const params = ReviewParams.parse(request.params);
    const { ids, status } = BulkFindingsBody.parse(request.body);
    const known = new Set(findDraft(params.id).findings.map((finding) => finding.id));
    const unknown = ids.find((findingId) => !known.has(findingId));
    if (unknown !== undefined) throw findingNotFound(unknown);
    store.setStatus(params.id, ids, status);
    return find(params.id);
  });

  app.post('/reviews/:id/discard', async (request) => {
    const params = ReviewParams.parse(request.params);
    const review = findIdle(params.id);
    if (review.status === 'published') {
      throw new AppError('REVIEW_NOT_DRAFT', 'Una revisión publicada no se descarta.', 409);
    }
    store.setDiscarded(params.id, true);
    return find(params.id);
  });

  app.post('/reviews/:id/restore', async (request) => {
    const params = ReviewParams.parse(request.params);
    if (findIdle(params.id).status === 'published') {
      throw new AppError('REVIEW_NOT_DRAFT', 'Una revisión publicada no se restaura.', 409);
    }
    store.setDiscarded(params.id, false);
    return find(params.id);
  });

  app.delete('/reviews/:id', async (request, reply) => {
    const params = ReviewParams.parse(request.params);
    findIdle(params.id);
    store.delete(params.id);
    return reply.code(204).send();
  });
};
