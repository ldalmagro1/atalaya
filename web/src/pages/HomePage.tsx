import { Link } from 'react-router-dom';
import type { Repo } from '@atalaya/contracts';
import { describeApiError } from '../api/errorMessages';
import { Button } from '../components/Button';
import { Card } from '../components/Card';
import { ErrorBox } from '../components/ErrorBox';
import { GitHubName } from '../components/GitHub';
import { GitHubConnection, GitHubStatusNotice } from '../components/GitHubStatusNotice';
import { HealthBanner } from '../components/HealthBanner';
import { Spinner } from '../components/Spinner';
import { buttonClass } from '../components/buttonClass';
import { api } from '../api/client';
import { useAsync } from '../hooks/useAsync';
import { usePlatform } from '../hooks/usePlatform';

/** Fecha de alta: el gateway la guarda en UTC como `AAAA-MM-DD HH:MM:SS`. */
function formatCreatedAt(value: string): string {
  const date = new Date(`${value.replace(' ', 'T')}Z`);
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleDateString('es', { day: 'numeric', month: 'long', year: 'numeric' });
}

function RepoCard({ repo }: { repo: Repo }) {
  return (
    <Card className="space-y-1">
      <h3 className="break-all">
        <Link
          to={`/repos/${repo.id}`}
          className="text-accent-600 hover:text-accent-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500"
        >
          {repo.owner}/{repo.name}
        </Link>
      </h3>
      <p className="text-sm text-text-600">Agregado el {formatCreatedAt(repo.createdAt)}</p>
    </Card>
  );
}

function RepoList() {
  const { repos } = usePlatform();

  if (repos.error) {
    return (
      <ErrorBox title="No se pudieron cargar los repositorios">
        <p className="mb-2">{describeApiError(repos.error)}</p>
        <Button variant="secondary" onClick={repos.reload}>
          Volver a cargar
        </Button>
      </ErrorBox>
    );
  }
  if (!repos.data) return <Spinner label="Cargando repositorios…" />;

  if (repos.data.repos.length === 0) {
    return (
      <Card className="space-y-2">
        <h3>Todavía no hay repositorios</h3>
        <p className="text-text-600">
          Un repositorio en Atalaya es un repositorio de <GitHubName /> que agregas para que las
          herramientas de la plataforma trabajen con él. Atalaya lo lee: no lo clona ni ejecuta su
          código.
        </p>
      </Card>
    );
  }

  return (
    <ul className="grid gap-4 sm:grid-cols-2">
      {repos.data.repos.map((repo) => (
        <li key={repo.id}>
          <RepoCard repo={repo} />
        </li>
      ))}
    </ul>
  );
}

export function HomePage() {
  const github = useAsync((signal) => api.githubStatus(signal));

  return (
    <>
      <HealthBanner problemsOnly />
      <GitHubStatusNotice status={github} />

      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1>Repositorios</h1>
          <Link to="/repos/nuevo" className={buttonClass()}>
            Agregar repositorio
          </Link>
        </div>
        <RepoList />
      </section>

      <GitHubConnection status={github} />
    </>
  );
}
