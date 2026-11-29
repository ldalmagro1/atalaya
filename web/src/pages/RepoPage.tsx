import { useParams, useSearchParams } from 'react-router-dom';
import type { RepoDetailView } from '@atalaya/contracts';
import { ApiRequestError, api } from '../api/client';
import { describeApiError } from '../api/errorMessages';
import { Badge } from '../components/Badge';
import { Button } from '../components/Button';
import { Card } from '../components/Card';
import { ErrorBox } from '../components/ErrorBox';
import { GitHubIcon } from '../components/GitHub';
import { GitHubAccessCheck } from '../components/GitHubAccessCheck';
import { Spinner } from '../components/Spinner';
import { Tabs } from '../components/Tabs';
import { buttonClass } from '../components/buttonClass';
import { useAsync } from '../hooks/useAsync';
import { usePlatform } from '../hooks/usePlatform';
import { webTools } from '../tools/registry';
import { NotFoundPage } from './NotFoundPage';

const repoNotFound = (
  <NotFoundPage
    title="Repositorio no encontrado"
    description="No hay ningún repositorio guardado con esa dirección."
  />
);

/** Id de la ruta como entero positivo; `null` si no lo es. */
function parseRepoId(value: string | undefined): number | null {
  if (!value || !/^[1-9]\d*$/.test(value)) return null;
  const id = Number(value);
  return Number.isSafeInteger(id) ? id : null;
}

export function RepoPage() {
  const id = parseRepoId(useParams().id);
  // La `key` descarta el estado del repo anterior al pasar de uno a otro.
  return id === null ? repoNotFound : <RepoView key={id} id={id} />;
}

function RepoView({ id }: { id: number }) {
  const { data, error, reload } = useAsync((signal) => api.repo(id, signal), [id]);

  if (error instanceof ApiRequestError && error.code === 'REPO_NOT_FOUND') return repoNotFound;
  if (!data) {
    return error ? (
      <ErrorBox title="No se pudo cargar el repositorio">
        <p className="mb-2">{describeApiError(error)}</p>
        <Button variant="secondary" onClick={reload}>
          Reintentar
        </Button>
      </ErrorBox>
    ) : (
      <Spinner label="Cargando el repositorio…" />
    );
  }

  return (
    <>
      <RepoHeader repo={data} />
      <Card>
        <GitHubAccessCheck repoId={id} onChecked={reload} />
      </Card>
      <RepoTabs repo={data} />
    </>
  );
}

function RepoHeader({ repo }: { repo: RepoDetailView }) {
  const { defaultBranch } = repo.config.github;
  const url = `https://github.com/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.name)}`;

  return (
    <header className="space-y-2">
      <h1 className="break-all">
        {repo.owner}/{repo.name}
      </h1>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <a href={url} target="_blank" rel="noopener noreferrer" className={buttonClass('github')}>
          <GitHubIcon />
          Ver en GitHub
        </a>
        {defaultBranch && (
          <p className="text-text-600">
            Rama por defecto: <strong className="font-bold text-text-900">{defaultBranch}</strong>
          </p>
        )}
      </div>
      {repo.toolsResolved && <EnabledTools toolsResolved={repo.toolsResolved} />}
    </header>
  );
}

function EnabledTools({
  toolsResolved,
}: {
  toolsResolved: NonNullable<RepoDetailView['toolsResolved']>;
}) {
  const { tools } = usePlatform();
  const enabled = Object.entries(toolsResolved).filter(([, config]) => config.enabled);

  if (enabled.length === 0) {
    return <p className="text-text-600">No hay herramientas habilitadas en este repositorio.</p>;
  }
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span>Herramientas habilitadas:</span>
      <ul aria-label="Herramientas habilitadas" className="flex flex-wrap gap-2">
        {enabled.map(([toolId, config]) => {
          const name = tools.data?.tools.find((tool) => tool.id === toolId)?.name ?? toolId;
          return (
            <li key={toolId}>
              <Badge variant={config.unavailable ? 'major' : 'success'}>
                {config.unavailable ? `${name} (sin respuesta)` : name}
              </Badge>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function RepoTabs({ repo }: { repo: RepoDetailView }) {
  const [searchParams, setSearchParams] = useSearchParams();
  const defs = webTools.flatMap((tool) => tool.repoTabs ?? []);
  const first = defs[0];

  if (!first) {
    return (
      <p className="text-text-600">
        Todavía no hay pestañas: aparecerán cuando una herramienta sume sus pantallas a la web.
      </p>
    );
  }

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
