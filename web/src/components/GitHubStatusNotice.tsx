import type { GitHubStatus } from '@atalaya/contracts';
import { ApiRequestError } from '../api/client';
import { describeApiError } from '../api/errorMessages';
import type { AsyncState } from '../hooks/useAsync';
import { GitHubIcon } from './GitHub';
import { Notice } from './Notice';

type Props = { status: AsyncState<GitHubStatus> };

/** Aviso de lo que impide usar GitHub; no muestra nada si el token funciona. */
export function GitHubStatusNotice({ status: { data, error } }: Props) {
  // Si el que falla es el gateway, ya lo informa `HealthBanner`.
  const gatewayDown =
    error instanceof ApiRequestError && ['NETWORK_ERROR', 'HTTP_ERROR'].includes(error.code);
  if (gatewayDown || (!error && (!data || data.valid))) return null;

  return (
    <div className="font-github">
      {error ? (
        <Notice variant="warning">
          No se pudo comprobar el token de GitHub. {describeApiError(error)}
        </Notice>
      ) : !data?.configured ? (
        <Notice variant="warning">
          <span className="font-bold">Falta configurar GitHub.</span> Sin un token no se pueden
          agregar ni verificar repositorios: define{' '}
          <span className="font-mono text-sm">GITHUB_TOKEN</span> en el{' '}
          <span className="font-mono text-sm">.env</span> y reinicia el gateway.
        </Notice>
      ) : (
        <Notice variant="error">
          El token de GitHub es inválido, venció o fue revocado. Revisa{' '}
          <span className="font-mono text-sm">GITHUB_TOKEN</span> en el{' '}
          <span className="font-mono text-sm">.env</span> y reinicia el gateway.
        </Notice>
      )}
    </div>
  );
}

/** Dato informativo en la esquina inferior derecha: con qué usuario se lee GitHub. */
export function GitHubConnection({ status: { data, error } }: Props) {
  if (error || !data?.valid) return null;
  return (
    <p className="fixed bottom-2 right-3 flex items-center gap-2 font-github text-sm text-text-600">
      <GitHubIcon />
      <span>
        Conectado a GitHub como <span className="font-bold">{data.login}</span>
      </span>
    </p>
  );
}
