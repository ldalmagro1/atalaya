import { useState } from 'react';
import type { PullSummary } from '@atalaya/contracts';
import { Button } from '../../components/Button';
import { Card } from '../../components/Card';
import { Spinner } from '../../components/Spinner';
import { useAsync } from '../../hooks/useAsync';
import type { RepoTabProps } from '../types';
import { reviewerApi } from './api';
import { formatDate, safeUrl } from './format';
import { RequestModal } from './RequestModal';
import { ContextHint, LoadError, linkClass } from './shared';

const cell = 'border-b border-background-200 px-3 py-2 align-middle';

export function PullsTab({ repo }: RepoTabProps) {
  const pulls = useAsync((signal) => reviewerApi.pulls(repo, signal), [repo.id]);
  const [requested, setRequested] = useState<PullSummary | null>(null);

  return (
    <div className="space-y-3">
      <ContextHint repoId={repo.id} />
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-xl">Pull requests abiertos</h2>
        <Button variant="secondary" disabled={pulls.loading} onClick={pulls.reload}>
          Actualizar
        </Button>
      </div>
      {pulls.error ? (
        <LoadError
          title="No se pudieron cargar los pull requests."
          error={pulls.error}
          onRetry={pulls.reload}
        />
      ) : !pulls.data ? (
        <Spinner label="Cargando los pull requests…" />
      ) : pulls.data.pulls.length === 0 ? (
        <p className="text-text-600">No hay pull requests abiertos.</p>
      ) : (
        <Card className="overflow-x-auto">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr>
                {['#', 'Título', 'Autor', 'Actualizado'].map((title) => (
                  <th key={title} scope="col" className={`${cell} font-bold`}>
                    {title}
                  </th>
                ))}
                <th scope="col" className={cell}>
                  <span className="sr-only">Acciones</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {pulls.data.pulls.map((pull) => (
                <tr key={pull.number}>
                  <td className={cell}>
                    <a
                      href={safeUrl(pull.htmlUrl)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={`${linkClass} font-github`}
                    >
                      #{pull.number}
                    </a>
                  </td>
                  <td className={`${cell} break-words`}>{pull.title}</td>
                  <td className={cell}>{pull.author}</td>
                  <td className={`${cell} text-text-600`}>{formatDate(pull.updatedAt)}</td>
                  <td className={`${cell} text-right`}>
                    <Button className="whitespace-nowrap" onClick={() => setRequested(pull)}>
                      Pedir revisión
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
      {requested && (
        <RequestModal
          key={requested.number}
          repo={repo}
          pull={requested}
          onClose={() => setRequested(null)}
        />
      )}
    </div>
  );
}
