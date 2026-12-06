import { Link, Navigate, useSearchParams } from 'react-router-dom';
import type { Repo, ReviewSummary } from '@atalaya/contracts';
import { Badge } from '../../components/Badge';
import { Button } from '../../components/Button';
import { Card } from '../../components/Card';
import { Spinner } from '../../components/Spinner';
import { parseRepoId } from '../../hooks/usePlatform';
import type { RepoTabProps } from '../types';
import { reviewerApi } from './api';
import { formatDate } from './format';
import { RISK, STATUS } from './labels';
import { REVIEW_PARAM, historyPath, reportPath, reviewRoutePath } from './paths';
import { ReportLoader } from './ReportLoader';
import { ReportView } from './ReportView';
import { ContextHint, LoadError, linkClass } from './shared';
import { usePolling } from './usePolling';

export const POLL_MS = 5000;

const cell = 'border-b border-background-200 px-3 py-2 align-middle';

/** Estado, riesgo y aceptados van centrados, cabecera y celdas, para que queden alineados. */
const COLUMNS = [
  { title: 'Pull request', centered: false },
  { title: 'Estado', centered: true },
  { title: 'Riesgo', centered: true },
  { title: 'Aceptados', centered: true },
  { title: 'Fecha', centered: false },
];

/** El historial del repositorio o, con `?review=`, el informe elegido. */
export function HistoryTab({ repo }: RepoTabProps) {
  const [searchParams] = useSearchParams();
  const requested = searchParams.get(REVIEW_PARAM);
  if (requested === null) return <ReviewList repo={repo} />;
  const reviewId = parseRepoId(requested);
  if (reviewId === null) return <Navigate replace to={historyPath(repo.id)} />;
  return <RepoReport key={reviewId} repo={repo} reviewId={reviewId} />;
}

function RepoReport({ repo, reviewId }: { repo: Repo; reviewId: number }) {
  return (
    <div className="space-y-4">
      <Link to={historyPath(repo.id)} className={linkClass}>
        <span aria-hidden="true">←</span> Volver al historial
      </Link>
      <ReportLoader reviewId={reviewId}>
        {(review) =>
          `${review.repoOwner}/${review.repoName}`.toLowerCase() ===
          `${repo.owner}/${repo.name}`.toLowerCase() ? (
            <ReportView initial={review} repoId={repo.id} />
          ) : (
            <Navigate replace to={reviewRoutePath(reviewId)} />
          )
        }
      </ReportLoader>
    </div>
  );
}

function ReviewList({ repo }: { repo: Repo }) {
  const { data, error, refresh } = usePolling(
    (signal) => reviewerApi.reviews(repo, signal),
    POLL_MS,
  );

  return (
    <div className="space-y-3">
      <ContextHint repoId={repo.id} />
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-xl">Revisiones</h2>
        <Button variant="secondary" onClick={refresh}>
          Actualizar
        </Button>
      </div>
      {error && (
        <LoadError title="No se pudo actualizar el historial." error={error} onRetry={refresh} />
      )}
      {!data ? (
        !error && <Spinner label="Cargando el historial…" />
      ) : data.reviews.length === 0 ? (
        <p className="text-text-600">
          Todavía no hay revisiones. Pide una desde Pull requests: el borrador aparece aquí cuando
          Claude lo guarda.
        </p>
      ) : (
        <ReviewTable repoId={repo.id} reviews={data.reviews} />
      )}
    </div>
  );
}

function ReviewTable({ repoId, reviews }: { repoId: number; reviews: ReviewSummary[] }) {
  return (
    <Card className="overflow-x-auto">
      <table className="w-full border-collapse text-left">
        <thead>
          <tr>
            {COLUMNS.map(({ title, centered }) => (
              <th
                key={title}
                scope="col"
                className={`${cell} font-bold ${centered ? 'text-center' : ''}`}
              >
                {title}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {reviews.map((review) => (
            <tr key={review.id} className="relative hover:bg-background-200">
              <td className={`${cell} break-words`}>
                {/* El enlace cubre toda la fila. */}
                <Link
                  to={reportPath(repoId, review.id)}
                  className={`${linkClass} after:absolute after:inset-0`}
                >
                  #{review.prNumber} {review.prTitle}
                </Link>
              </td>
              <td className={`${cell} text-center`}>
                <Badge variant={STATUS[review.status].variant}>{STATUS[review.status].text}</Badge>
              </td>
              <td className={`${cell} text-center`}>
                <Badge variant={RISK[review.risk].variant}>{RISK[review.risk].text}</Badge>
              </td>
              <td className={`${cell} text-center`}>
                {review.acceptedCount}/{review.findingCount}
              </td>
              <td className={`${cell} text-text-600`}>{formatDate(review.createdAt)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}
