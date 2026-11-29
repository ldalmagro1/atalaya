import { useSearchParams } from 'react-router-dom';
import type { RepoDetailView } from '@atalaya/contracts';
import { ApiRequestError } from '../api/client';
import { describeApiError } from '../api/errorMessages';
import { Button } from '../components/Button';
import { ErrorBox } from '../components/ErrorBox';
import { GitHubIcon } from '../components/GitHub';
import { GitHubAccessCheck } from '../components/GitHubAccessCheck';
import { Spinner } from '../components/Spinner';
import { Tabs } from '../components/Tabs';
import { buttonClass } from '../components/buttonClass';
import { usePlatform } from '../hooks/usePlatform';
import { webTools } from '../tools/registry';
import { NotFoundPage } from './NotFoundPage';

const repoNotFound = (
  <NotFoundPage
    title="Repositorio no encontrado"
    description="No hay ningún repositorio guardado con esa dirección."
  />
);

export function RepoPage() {
  const { id, repo, error, reload } = usePlatform().selected;

  if (id === null || (error instanceof ApiRequestError && error.code === 'REPO_NOT_FOUND')) {
    return repoNotFound;
  }
  if (error) {
    return (
      <ErrorBox title="No se pudo cargar el repositorio">
        <p className="mb-2">{describeApiError(error)}</p>
        <Button variant="secondary" onClick={reload}>
          Reintentar
        </Button>
      </ErrorBox>
    );
  }
  if (!repo) return <Spinner label="Cargando el repositorio…" />;

  const url = `https://github.com/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.name)}`;
  const { defaultBranch } = repo.config.github;

  return (
    // La `key` descarta el estado del repo anterior al pasar de uno a otro.
    <div key={repo.id} className="space-y-6">
      <header className="space-y-2">
        <h1 className="break-all">
          {repo.owner}/{repo.name}
        </h1>
        {defaultBranch && (
          <p className="text-text-600">
            Rama por defecto: <strong className="font-bold text-text-900">{defaultBranch}</strong>
          </p>
        )}
      </header>
      <ToolContent repo={repo} />
      {/* Siempre lo último de la página. */}
      <GitHubAccessCheck
        repoId={repo.id}
        onChecked={reload}
        actions={
          <a href={url} target="_blank" rel="noopener noreferrer" className={buttonClass('github')}>
            <GitHubIcon />
            Ver en GitHub
          </a>
        }
      />
    </div>
  );
}

/** Las pantallas de la herramienta elegida en la barra (`?tool=`). */
function ToolContent({ repo }: { repo: RepoDetailView }) {
  const [searchParams, setSearchParams] = useSearchParams();
  const resolved = repo.toolsResolved;
  if (!resolved) return null;

  const enabled = Object.keys(resolved).filter(
    (id) => resolved[id]?.enabled && !resolved[id]?.unavailable,
  );
  const toolId = searchParams.get('tool');

  if (toolId === null || !enabled.includes(toolId)) {
    const anyEnabled = Object.values(resolved).some((config) => config.enabled);
    return (
      <p className="text-text-600">
        {anyEnabled
          ? 'Elige una herramienta en la barra superior.'
          : 'No hay herramientas habilitadas en este repositorio.'}
      </p>
    );
  }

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
