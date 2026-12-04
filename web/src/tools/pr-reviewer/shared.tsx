import { Link } from 'react-router-dom';
import { Button } from '../../components/Button';
import { GitHubIcon } from '../../components/GitHub';
import { Notice } from '../../components/Notice';
import { buttonClass } from '../../components/buttonClass';
import { describeError } from './errors';
import { safeUrl } from './format';

export const linkClass =
  'text-accent-600 hover:text-accent-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500';

/** De dónde sale lo que Claude sabe del proyecto. */
export function ContextHint({ repoId }: { repoId: number }) {
  return (
    <p className="text-sm text-text-600">
      Esta herramienta usa el contexto del repositorio para guiar las revisiones. Se completa en la{' '}
      <Link to={`/repos/${repoId}/settings`} className={linkClass}>
        configuración del repositorio
      </Link>
      .
    </p>
  );
}

export function LoadError({
  title,
  error,
  onRetry,
}: {
  title: string;
  error: unknown;
  onRetry: () => void;
}) {
  return (
    <Notice
      variant="error"
      action={
        <Button variant="secondary" onClick={onRetry}>
          Reintentar
        </Button>
      }
    >
      <span className="font-bold">{title}</span> {describeError(error)}
    </Notice>
  );
}

export function GitHubLink({ url, children }: { url: string; children: string }) {
  return (
    <a
      href={safeUrl(url)}
      target="_blank"
      rel="noopener noreferrer"
      className={buttonClass('github')}
    >
      <GitHubIcon />
      {children}
    </a>
  );
}
