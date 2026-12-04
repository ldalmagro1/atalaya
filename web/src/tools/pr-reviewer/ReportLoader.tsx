import type { ReactNode } from 'react';
import type { ReviewDetail } from '@atalaya/contracts';
import { Spinner } from '../../components/Spinner';
import { useAsync } from '../../hooks/useAsync';
import { NotFoundPage } from '../../pages/NotFoundPage';
import { reviewerApi } from './api';
import { isCode } from './errors';
import { LoadError } from './shared';

export const reviewNotFound = (
  <NotFoundPage
    title="Revisión no encontrada"
    description="No hay ninguna revisión guardada con esa dirección."
  />
);

/** Carga una revisión y se la pasa a `children`; muestra la espera y los errores. */
export function ReportLoader({
  reviewId,
  children,
}: {
  reviewId: number;
  children: (review: ReviewDetail) => ReactNode;
}) {
  const review = useAsync((signal) => reviewerApi.review(reviewId, signal), [reviewId]);
  if (isCode(review.error, 'REVIEW_NOT_FOUND')) return reviewNotFound;
  if (review.error) {
    return (
      <LoadError
        title="No se pudo cargar la revisión."
        error={review.error}
        onRetry={review.reload}
      />
    );
  }
  if (!review.data) return <Spinner label="Cargando la revisión…" />;
  return children(review.data);
}
