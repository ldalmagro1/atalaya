import { Link, useParams } from 'react-router-dom';
import { api } from '../api/client';
import { DeleteRepo } from '../components/DeleteRepo';
import { RepoGitHubSettings } from '../components/RepoGitHubSettings';
import { RepoJiraSettings } from '../components/RepoJiraSettings';
import { RepoTextSettings } from '../components/RepoTextSettings';
import { RepoToolsSettings } from '../components/RepoToolsSettings';
import { Spinner } from '../components/Spinner';
import { buttonClass } from '../components/buttonClass';
import { useAsync } from '../hooks/useAsync';
import { parseRepoId, usePlatform } from '../hooks/usePlatform';
import { RepoLoadError, repoNotFound } from './repoLoad';

export function RepoSettingsPage() {
  const id = parseRepoId(useParams().id);
  const { selected } = usePlatform();
  // Pide su propia copia al abrirse: los formularios parten de lo guardado ahora, no de lo que se
  // cargó al entrar al repositorio.
  const { data, error, reload } = useAsync(
    async (signal) => (id === null ? null : api.repo(id, signal)),
    [id],
  );
  const repo = data && data.id === id ? data : null;

  if (id === null) return repoNotFound;
  if (error) return <RepoLoadError error={error} onRetry={reload} />;
  if (!repo) return <Spinner label="Cargando la configuración…" />;

  return (
    // La `key` descarta los formularios del repo anterior al pasar de uno a otro.
    <div key={repo.id} className="space-y-6">
      <header className="space-y-2">
        <Link to={`/repos/${repo.id}`} className={buttonClass('ghost', '-ml-3', 'medium')}>
          <span aria-hidden="true">←</span> Volver al repositorio
        </Link>
        <h1 className="text-2xl">Configuración del repositorio</h1>
        <p className="break-all text-text-600">
          {repo.owner}/{repo.name}
        </p>
      </header>
      <RepoGitHubSettings repoId={repo.id} onChecked={selected.reload} />
      <RepoJiraSettings repo={repo} onSaved={selected.reload} />
      <RepoTextSettings repo={repo} field="description" onSaved={selected.reload} />
      <RepoTextSettings repo={repo} field="context" onSaved={selected.reload} />
      <RepoToolsSettings repo={repo} onSaved={selected.reload} onRetry={reload} />
      <DeleteRepo repo={repo} />
    </div>
  );
}
