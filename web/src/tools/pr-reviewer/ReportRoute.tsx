import { Navigate, useParams } from 'react-router-dom';
import type { ReviewDetail } from '@atalaya/contracts';
import { api } from '../../api/client';
import { Notice } from '../../components/Notice';
import { Spinner } from '../../components/Spinner';
import { useAsync } from '../../hooks/useAsync';
import { parseRepoId } from '../../hooks/usePlatform';
import { TOOL_ID, reportPath } from './paths';
import { ReportLoader, reviewNotFound } from './ReportLoader';
import { ReportView } from './ReportView';

/** `/tools/pr_reviewer/reviews/:id`: lleva el informe a su repositorio, para ver la barra. */
export function ReportRoute() {
  const reviewId = parseRepoId(useParams().id);
  if (reviewId === null) return reviewNotFound;
  return (
    <ReportLoader key={reviewId} reviewId={reviewId}>
      {(review) => <Locate review={review} />}
    </ReportLoader>
  );
}

type Place = { repoId: number | null; blocked: string | null };

/** Dónde mostrar la revisión: en su repositorio, o aquí si allí no se podría abrir. */
async function locate(review: ReviewDetail, signal: AbortSignal): Promise<Place> {
  const wanted = `${review.repoOwner}/${review.repoName}`.toLowerCase();
  const { repos } = await api.repos(signal);
  const found = repos.find((repo) => `${repo.owner}/${repo.name}`.toLowerCase() === wanted);
  if (!found) return { repoId: null, blocked: 'El repositorio ya no está en Atalaya.' };
  const config = (await api.repo(found.id, signal)).toolsResolved?.[TOOL_ID];
  const blocked = config?.unavailable
    ? 'El revisor de PR no responde en este repositorio.'
    : config?.enabled
      ? null
      : 'El revisor de PR está deshabilitado en este repositorio.';
  return { repoId: found.id, blocked };
}

function Locate({ review }: { review: ReviewDetail }) {
  const place = useAsync((signal) => locate(review, signal), [review.id]);

  if (!place.data && !place.error) return <Spinner label="Abriendo la revisión…" />;
  if (place.data && place.data.repoId !== null && place.data.blocked === null) {
    return <Navigate replace to={reportPath(place.data.repoId, review.id)} />;
  }
  const repoId = place.data?.repoId ?? null;
  return (
    <div className="space-y-4">
      <Notice variant="warning">
        {place.data?.blocked ?? 'No se pudo comprobar el repositorio de esta revisión.'}
      </Notice>
      <ReportView initial={review} repoId={repoId} />
    </div>
  );
}
