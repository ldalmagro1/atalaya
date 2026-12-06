import { Link } from 'react-router-dom';
import type { RepoDetailView } from '@atalaya/contracts';
import { api } from '../api/client';
import { useAsync } from '../hooks/useAsync';
import { Notice } from './Notice';
import { buttonClass } from './buttonClass';

/**
 * Aviso de la página del repositorio: solo aparece si hay cambios al backlog de Jira esperando
 * revisión. Sin Jira vinculado, sin pendientes o si no se pudo leer, no muestra nada: es un aviso,
 * no una pantalla, y no debe estorbar.
 */
export function PendingBacklogChanges({ repo }: { repo: RepoDetailView }) {
  const linked = repo.config.jira !== null;
  const history = useAsync(
    async (signal) => (linked ? api.backlogChanges(repo.id, signal) : null),
    [repo.id, linked],
  );
  const pending = history.data?.changes.filter((change) => change.status === 'pending').length ?? 0;
  if (pending === 0) return null;

  return (
    <Notice
      variant="info"
      action={
        <Link to={`/repos/${repo.id}/backlog-changes`} className={buttonClass('secondary')}>
          Revisar
        </Link>
      }
    >
      {pending === 1
        ? 'Hay 1 cambio al backlog de Jira esperando tu revisión.'
        : `Hay ${pending} cambios al backlog de Jira esperando tu revisión.`}
    </Notice>
  );
}
