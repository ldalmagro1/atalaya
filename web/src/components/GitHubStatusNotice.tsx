import { ApiRequestError, api } from '../api/client';
import { describeApiError } from '../api/errorMessages';
import { useAsync } from '../hooks/useAsync';
import { GitHubIcon } from './GitHub';
import { Notice } from './Notice';

/** Estado del token de GitHub: usuario conectado, o qué falta para que funcione. */
export function GitHubStatusNotice() {
  return (
    <div className="font-github empty:hidden">
      <GitHubStatus />
    </div>
  );
}

function GitHubStatus() {
  const { data, error } = useAsync((signal) => api.githubStatus(signal));

  if (error) {
    // Si el que falla es el gateway, ya lo informa `HealthBanner`.
    const gatewayDown =
      error instanceof ApiRequestError && ['NETWORK_ERROR', 'HTTP_ERROR'].includes(error.code);
    return gatewayDown ? null : (
      <Notice variant="warning">
        No se pudo comprobar el token de GitHub. {describeApiError(error)}
      </Notice>
    );
  }
  if (!data) return null;

  if (!data.configured) {
    return (
      <Notice variant="warning">
        No hay un token de GitHub: sin él no se pueden agregar ni verificar repositorios.
      </Notice>
    );
  }
  if (!data.valid) {
    return (
      <Notice variant="error">
        El token de GitHub es inválido, venció o fue revocado. Revisa{' '}
        <span className="font-mono text-sm">GITHUB_TOKEN</span> en el{' '}
        <span className="font-mono text-sm">.env</span> y reinicia el gateway.
      </Notice>
    );
  }
  return (
    <p className="flex items-center gap-2 text-text-600">
      <GitHubIcon />
      <span>
        Conectado a GitHub como <span className="font-bold">{data.login}</span>.
      </span>
    </p>
  );
}
