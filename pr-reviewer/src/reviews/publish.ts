import { createHash } from 'node:crypto';
import type {
  PublishPlan,
  PublishPreviewResponse,
  PublishResponse,
  ReviewDetail,
} from '@atalaya/contracts';
import { AppError, type RepoProvider, type RepoRef } from '@atalaya/core';
import { annotatePatch } from '../diff/annotate.js';
import { openRepo, type RepoAccessOptions } from '../repo-access.js';
import { buildPublishPlan } from './publishPlan.js';
import type { ReviewStore } from './store.js';

/** Máximo que admite GitHub en el cuerpo de un review y en cada comentario. */
export const GITHUB_BODY_LIMIT = 65_536;

export interface PublisherOptions extends RepoAccessOptions {
  store: ReviewStore;
}

export interface Publisher {
  /** Lo que se publicaría ahora. No escribe nada. */
  preview(reviewId: number): Promise<PublishPreviewResponse>;
  /** Publica como comentario, si lo que se publicaría es lo que se vio en la vista previa. */
  publish(reviewId: number, previewHash: string): Promise<PublishResponse>;
  isPublishing(reviewId: number): boolean;
}

export const publishInProgress = () =>
  new AppError('PUBLISH_IN_PROGRESS', 'La revisión se está publicando: espere a que termine.', 409);

const hashOf = (plan: PublishPlan) =>
  createHash('sha256').update(JSON.stringify(plan)).digest('hex');

function assertFits(plan: PublishPlan): void {
  const longest = Math.max(plan.body.length, ...plan.inline.map((comment) => comment.body.length));
  if (longest > GITHUB_BODY_LIMIT) {
    throw new AppError(
      'PUBLISH_TOO_LARGE',
      `Un texto de la publicación tiene ${longest} caracteres y GitHub admite ${GITHUB_BODY_LIMIT}. Descarte o acorte hallazgos.`,
      422,
      { chars: longest, max: GITHUB_BODY_LIMIT },
    );
  }
}

/** Sale de la misma lectura de la revisión que el plan, así que no pueden desencontrarse. */
function inlineChanges(plan: PublishPlan, review: ReviewDetail) {
  const general = new Set(plan.general.map((finding) => finding.id));
  const changes = review.findings
    .filter((finding) => finding.status === 'accepted' && !general.has(finding.id))
    .map((finding) =>
      finding.publishSuggestion === false ? null : (finding.suggestedChange ?? null),
    );
  return changes.some(Boolean) ? { inlineChanges: changes } : {};
}

/** Un fallo al escribir: lo que ya se leyó del PR descarta que el repositorio no exista. */
function publishError(error: unknown): unknown {
  if (!(error instanceof AppError)) return error;
  if (error.code === 'REPO_NOT_FOUND_OR_NO_ACCESS') {
    return new AppError(
      'GITHUB_WRITE_DENIED',
      'GitHub no permitió publicar: revise que GITHUB_TOKEN tenga el permiso «Pull requests: Read and write» sobre este repositorio.',
      403,
    );
  }
  if (error.code === 'GITHUB_UNAVAILABLE') {
    return new AppError(
      error.code,
      'No se pudo confirmar la publicación en GitHub. Antes de reintentar, revise en el PR que no haya quedado publicada.',
      error.status,
    );
  }
  return error;
}

/** La única escritura en GitHub de la herramienta. Solo la usan las rutas de la web. */
export function createPublisher(options: PublisherOptions): Publisher {
  const { store } = options;
  const publishing = new Set<number>();

  const findPublishable = (reviewId: number): ReviewDetail => {
    const review = store.get(reviewId);
    if (!review) throw new AppError('REVIEW_NOT_FOUND', `No existe la revisión ${reviewId}.`, 404);
    if (review.status !== 'draft') {
      const reason = review.status === 'discarded' ? 'está descartada' : 'ya se publicó';
      throw new AppError('REVIEW_NOT_DRAFT', `La revisión ${reason}.`, 409);
    }
    // Sin hallazgos se publica el resumen solo. Con todos descartados no: el resumen puede
    // mencionar justo lo que se descartó.
    if (review.acceptedCount === 0 && review.findings.length > 0) {
      throw new AppError(
        'NOTHING_TO_PUBLISH',
        'La revisión no tiene hallazgos aceptados para publicar.',
        422,
      );
    }
    return review;
  };

  /** Arma el plan con el diff actual del PR, siempre que siga en el commit revisado. */
  const prepare = async (
    review: ReviewDetail,
  ): Promise<{ plan: PublishPlan; provider: RepoProvider; ref: RepoRef }> => {
    const { provider, ref } = await openRepo(options, {
      owner: review.repoOwner,
      name: review.repoName,
    });
    const files = await provider.listPullFiles(ref, review.prNumber);
    // Después de los archivos: un commit que llegue entre las dos lecturas también se detecta.
    const pull = await provider.getPull(ref, review.prNumber);
    if (pull.headSha.toLowerCase() !== review.headSha.toLowerCase()) {
      throw new AppError(
        'PR_UPDATED',
        'El PR tiene commits nuevos desde esta revisión: hay que revisarlo de nuevo.',
        409,
      );
    }
    const validLines = new Map(
      files.flatMap((file) =>
        file.patch ? [[file.filename, annotatePatch(file.patch).validNewLines] as const] : [],
      ),
    );
    return { plan: buildPublishPlan(review, review.findings, validLines), provider, ref };
  };

  const send = async (review: ReviewDetail, previewHash: string): Promise<PublishResponse> => {
    const { plan, provider, ref } = await prepare(review);
    if (hashOf(plan) !== previewHash) {
      throw new AppError(
        'PREVIEW_MISMATCH',
        'Lo que se publicaría cambió desde la vista previa: vuelva a abrirla y confirme.',
        409,
      );
    }
    assertFits(plan);
    const create = (input: Pick<PublishPlan, 'body' | 'inline'>) =>
      provider.createCommentReview(ref, review.prNumber, {
        commitId: review.headSha,
        body: input.body,
        comments: input.inline,
      });

    let downgradedToGeneral = false;
    let created: { htmlUrl: string };
    try {
      try {
        created = await create(plan);
      } catch (error) {
        if (!(error instanceof AppError) || error.code !== 'INVALID_INLINE_COMMENTS') throw error;
        // GitHub no creó nada: se reintenta una vez con todo en el cuerpo.
        const general = buildPublishPlan(review, review.findings, new Map());
        assertFits(general);
        downgradedToGeneral = true;
        created = await create(general);
      }
    } catch (error) {
      throw publishError(error);
    }
    store.markPublished(review.id, created.htmlUrl);
    return { htmlUrl: created.htmlUrl, downgradedToGeneral };
  };

  return {
    async preview(reviewId) {
      const review = findPublishable(reviewId);
      const { plan } = await prepare(review);
      assertFits(plan);
      return { ...plan, ...inlineChanges(plan, review), previewHash: hashOf(plan) };
    },
    async publish(reviewId, previewHash) {
      if (publishing.has(reviewId)) throw publishInProgress();
      const review = findPublishable(reviewId);
      // Se toma antes de la primera espera: dos pedidos a la vez no publican dos veces.
      publishing.add(reviewId);
      try {
        return await send(review, previewHash);
      } finally {
        publishing.delete(reviewId);
      }
    },
    isPublishing: (reviewId) => publishing.has(reviewId),
  };
}
