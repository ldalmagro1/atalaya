import type { Risk, FindingStatus, ReviewDetail } from '@atalaya/contracts';
import {
  AppError,
  type PullDetail,
  type PullFile,
  type RepoProvider,
  type RepoRef,
} from '@atalaya/core';
import type { ReviewStore } from './store.js';

/** Qué pasó con el PR desde la revisión anterior. */
export type SincePrevious =
  | { kind: 'unchanged' }
  | {
      kind: 'changed';
      commits: { sha: string; title: string }[];
      files: PullFile[];
      /** GitHub no entregó todos los commits o archivos. */
      truncated: boolean;
    }
  /** El historial se reescribió (rebase o force-push): el commit revisado ya no es ancestro. */
  | { kind: 'rewritten' }
  /** No se pudo comparar; `code` es el código del error de la plataforma. */
  | { kind: 'unavailable'; code: string };

export interface PreviousFinding {
  severity: string;
  title: string;
  file: string | null;
  lineStart: number | null;
  status: FindingStatus;
}

/** La revisión más reciente del mismo PR, con lo que cambió después. */
export interface PreviousReview {
  id: number;
  /** `YYYY-MM-DD HH:MM:SS`, en UTC. */
  createdAt: string;
  headSha: string;
  risk: Risk;
  summary: string;
  published: boolean;
  findings: PreviousFinding[];
  since: SincePrevious;
}

function toPrevious(review: ReviewDetail, since: SincePrevious): PreviousReview {
  return {
    id: review.id,
    createdAt: review.createdAt,
    headSha: review.headSha,
    risk: review.risk,
    summary: review.summary,
    published: review.status === 'published',
    findings: review.findings.map(({ severity, title, file, lineStart, status }) => ({
      severity,
      title,
      file,
      lineStart,
      status,
    })),
    since,
  };
}

/**
 * La revisión anterior de este PR (la más reciente que no se descartó) y lo que cambió desde su
 * commit. Nunca falla por la comparación: sin ella, la revisión sigue con el PR completo.
 */
export async function loadPreviousReview(options: {
  store: ReviewStore;
  provider: RepoProvider;
  ref: RepoRef;
  pull: PullDetail;
}): Promise<PreviousReview | null> {
  const { store, provider, ref, pull } = options;
  const review = store.latestForPull(ref, pull.number);
  if (!review) return null;
  if (review.headSha.toLowerCase() === pull.headSha.toLowerCase()) {
    return toPrevious(review, { kind: 'unchanged' });
  }
  try {
    const comparison = await provider.compareCommits(ref, review.headSha, pull.headSha);
    if (comparison.status === 'identical') return toPrevious(review, { kind: 'unchanged' });
    if (comparison.status !== 'ahead') return toPrevious(review, { kind: 'rewritten' });
    return toPrevious(review, {
      kind: 'changed',
      commits: comparison.commits,
      files: comparison.files,
      truncated: comparison.truncated,
    });
  } catch (error) {
    if (!(error instanceof AppError)) throw error;
    return toPrevious(review, { kind: 'unavailable', code: error.code });
  }
}
