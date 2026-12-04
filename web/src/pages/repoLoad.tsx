import { ApiRequestError } from '../api/client';
import { describeApiError } from '../api/errorMessages';
import { Button } from '../components/Button';
import { ErrorBox } from '../components/ErrorBox';
import { NotFoundPage } from './NotFoundPage';

export const repoNotFound = (
  <NotFoundPage
    title="Repositorio no encontrado"
    description="No hay ningún repositorio guardado con esa dirección."
  />
);

/** Lo que muestran las páginas de un repositorio cuando no se pudo cargar. */
export function RepoLoadError({ error, onRetry }: { error: Error; onRetry: () => void }) {
  if (error instanceof ApiRequestError && error.code === 'REPO_NOT_FOUND') return repoNotFound;
  return (
    <ErrorBox title="No se pudo cargar el repositorio">
      <p className="mb-2">{describeApiError(error)}</p>
      <Button variant="secondary" onClick={onRetry}>
        Reintentar
      </Button>
    </ErrorBox>
  );
}
