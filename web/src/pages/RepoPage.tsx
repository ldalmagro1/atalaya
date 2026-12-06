import { Link, useSearchParams } from 'react-router-dom';
import type { RepoDetailView } from '@atalaya/contracts';
import { GitHubIcon } from '../components/GitHub';
import { GitHubAccessCheck } from '../components/GitHubAccessCheck';
import { PendingBacklogChanges } from '../components/PendingBacklogChanges';
import { RepoReadmeCard } from '../components/RepoReadmeCard';
import { Spinner } from '../components/Spinner';
import { Tabs } from '../components/Tabs';
import { buttonClass } from '../components/buttonClass';
import { usePlatform } from '../hooks/usePlatform';
import { webTools } from '../tools/registry';
import { RepoLoadError, repoNotFound } from './repoLoad';

export function RepoPage() {
  const { id, repo, error, reload } = usePlatform().selected;
  const [searchParams] = useSearchParams();

  if (id === null) return repoNotFound;
  if (error) return <RepoLoadError error={error} onRetry={reload} />;
  if (!repo) return <Spinner label="Cargando el repositorio…" />;

  const url = `https://github.com/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.name)}`;
  const { defaultBranch } = repo.config.github;
  const resolved = repo.toolsResolved ?? {};
  const requested = searchParams.get('tool');
  // La herramienta de `?tool=`, solo si se puede abrir en este repositorio.
  const config = requested === null ? undefined : resolved[requested];
  const toolId = config?.enabled && !config.unavailable ? requested : null;
  const configs = Object.values(resolved);
  const noneEnabled = repo.toolsResolved !== undefined && !configs.some((entry) => entry.enabled);

  return (
    // La `key` descarta el estado del repo anterior al pasar de uno a otro.
    <div key={repo.id} className="space-y-6">
      <header className="space-y-2">
        {toolId !== null && (
          <Link to={`/repos/${repo.id}`} className={buttonClass('ghost', '-ml-3', 'medium')}>
            <span aria-hidden="true">←</span> Volver al repositorio
          </Link>
        )}
        <h1 className="break-all">
          {repo.owner}/{repo.name}
        </h1>
        {defaultBranch && (
          <p className="text-text-600">
            Rama por defecto: <strong className="font-bold text-text-900">{defaultBranch}</strong>
          </p>
        )}
      </header>
      {toolId !== null ? (
        <ToolContent repo={repo} toolId={toolId} />
      ) : (
        <>
          <PendingBacklogChanges repo={repo} />
          {noneEnabled && (
            <p className="text-text-600">No hay herramientas habilitadas en este repositorio.</p>
          )}
          <RepoReadmeCard repo={repo} repoUrl={url} />
        </>
      )}
      <GitHubAccessCheck
        floating
        repoId={repo.id}
        onChecked={reload}
        actions={
          <>
            <Link
              to={`/repos/${repo.id}/settings`}
              className={buttonClass('ghost', 'font-body', 'medium')}
            >
              Configuración del repositorio
            </Link>
            <a
              href={url}
              target="_blank"
              rel="noopener noreferrer"
              className={buttonClass('github')}
            >
              <GitHubIcon />
              Ver en GitHub
            </a>
          </>
        }
      />
    </div>
  );
}

/** Las pantallas de la herramienta elegida en la barra (`?tool=`). */
function ToolContent({ repo, toolId }: { repo: RepoDetailView; toolId: string }) {
  const [searchParams, setSearchParams] = useSearchParams();

  const defs = webTools.find((tool) => tool.toolId === toolId)?.repoTabs ?? [];
  const first = defs[0];
  if (!first) {
    return <p className="text-text-600">Esta herramienta todavía no tiene pantallas en la web.</p>;
  }
  // Con una sola pantalla no hace falta elegir entre pestañas.
  if (defs.length === 1) return <first.component repo={repo} />;

  const requested = searchParams.get('tab');
  const activeId = defs.some((def) => def.id === requested) ? requested! : first.id;

  return (
    <Tabs
      activeId={activeId}
      onChange={(tabId) =>
        setSearchParams(
          (current) => {
            const next = new URLSearchParams(current);
            next.set('tab', tabId);
            return next;
          },
          { replace: true },
        )
      }
      tabs={defs.map(({ id, label, component: Component }) => ({
        id,
        label,
        content: <Component repo={repo} />,
      }))}
    />
  );
}
