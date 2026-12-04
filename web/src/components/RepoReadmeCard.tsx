import type { Repo } from '@atalaya/contracts';
import { Link } from 'react-router-dom';
import { api } from '../api/client';
import { describeApiError } from '../api/errorMessages';
import { useAsync } from '../hooks/useAsync';
import { Button } from './Button';
import { Card } from './Card';
import { GitHubIcon } from './GitHub';
import { MarkdownView } from './MarkdownView';
import { Notice } from './Notice';
import { Spinner } from './Spinner';
import { buttonClass } from './buttonClass';

// Los títulos de un README no compiten con el de la página.
const headings =
  '[&_h1]:text-2xl [&_h2]:text-xl [&_h3]:text-base [&_h4]:text-base [&_h1]:font-bold [&_h2]:font-bold';

/**
 * Lo que muestra la página de un repositorio sin una herramienta elegida: su `README.md` o, si no
 * hay, la descripción guardada y cómo sumar uno.
 */
export function RepoReadmeCard({ repo, repoUrl }: { repo: Repo; repoUrl: string }) {
  const { data, error, reload } = useAsync((signal) => api.repoReadme(repo.id, signal), [repo.id]);

  if (error) {
    return (
      <Notice
        variant="warning"
        action={
          <Button variant="secondary" onClick={reload}>
            Reintentar
          </Button>
        }
      >
        No se pudo leer el README. {describeApiError(error)}
      </Notice>
    );
  }
  if (!data) return <Spinner label="Leyendo el README…" />;
  if (data.content === null) return <MissingReadme repo={repo} repoUrl={repoUrl} />;

  return (
    <section aria-label="README">
      <Card className={`space-y-3 ${headings}`}>
        <p className="border-b border-background-300 pb-2 font-mono text-sm text-text-600">
          README.md
        </p>
        <MarkdownView repoUrl={repoUrl}>{data.content}</MarkdownView>
      </Card>
    </section>
  );
}

function MissingReadme({ repo, repoUrl }: { repo: Repo; repoUrl: string }) {
  const { description } = repo.config;
  const hasDescription = Boolean(description?.trim());
  const { defaultBranch } = repo.config.github;
  // Sin saber la rama no se puede abrir el editor de GitHub: se enlaza el repositorio.
  const addUrl = defaultBranch
    ? `${repoUrl}/new/${encodeURIComponent(defaultBranch)}?filename=README.md`
    : repoUrl;

  return (
    <div className="space-y-4">
      {hasDescription && (
        <section aria-label="Descripción">
          <Card className={`space-y-3 ${headings}`}>
            <MarkdownView repoUrl={repoUrl}>{description!}</MarkdownView>
          </Card>
        </section>
      )}
      <Card className="space-y-3">
        <h2 className="text-xl">Suma un README a este repositorio</h2>
        <p className="text-text-600">
          No encontramos un README.md en su raíz (o el token no puede leerlo). Cuando lo agregues,
          se va a mostrar aquí.
          {!hasDescription && ' Mientras tanto, puedes escribir una descripción.'}
        </p>
        <div className="flex flex-wrap gap-3">
          <a
            href={addUrl}
            target="_blank"
            rel="noopener noreferrer"
            className={buttonClass('github')}
          >
            <GitHubIcon />
            Agregar README en GitHub
          </a>
          <Link to={`/repos/${repo.id}/settings`} className={buttonClass('secondary')}>
            {hasDescription ? 'Editar la descripción' : 'Agregar una descripción'}
          </Link>
        </div>
      </Card>
    </div>
  );
}
