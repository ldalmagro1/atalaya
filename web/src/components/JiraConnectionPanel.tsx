import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { JiraConnection } from '@atalaya/contracts';
import { api } from '../api/client';
import { describeApiError } from '../api/errorMessages';
import { Badge } from './Badge';
import { Button } from './Button';
import { buttonClass } from './buttonClass';
import { ErrorBox } from './ErrorBox';
import { Modal } from './Modal';
import { Notice } from './Notice';
import { SelectField } from './SelectField';

/** Cómo terminó la ida a Atlassian, según el `?jira=` con el que vuelve el gateway. */
const OUTCOMES: Record<string, string> = {
  JIRA_OAUTH_DENIED: 'No se autorizó el acceso en Atlassian.',
  JIRA_OAUTH_STATE: 'El pedido de autorización venció o ya se usó. Vuelve a intentarlo.',
  JIRA_OAUTH_REJECTED: 'Atlassian rechazó la autorización. Revisa el client id y el client secret.',
  JIRA_OAUTH_NO_SITE: 'La cuenta autorizada no tiene acceso a ningún sitio de Jira.',
  JIRA_OAUTH_NOT_CONFIGURED: 'Falta configurar la app OAuth de Jira en el gateway.',
  JIRA_OAUTH_STORAGE: 'El gateway no puede escribir en su carpeta de datos.',
  JIRA_UNAVAILABLE: 'No se pudo conectar con Atlassian. Reintenta más tarde.',
};

/** Lee `?jira=` una sola vez y lo quita de la dirección. */
function useOutcome(): string | null {
  const [params, setParams] = useSearchParams();
  const [outcome] = useState(() => params.get('jira'));
  useEffect(() => {
    if (!params.has('jira')) return;
    const next = new URLSearchParams(params);
    next.delete('jira');
    setParams(next, { replace: true });
  }, [params, setParams]);
  return outcome;
}

/**
 * Conexión de Atlassian de la instalación: una sola, compartida por todos los repositorios.
 * Conectar es una navegación al gateway, que redirige a la pantalla de Atlassian.
 */
export function JiraConnectionPanel({
  repoId,
  connection,
  onChange,
}: {
  repoId: number;
  connection: JiraConnection;
  onChange: (connection: JiraConnection) => void;
}) {
  const outcome = useOutcome();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [chosen, setChosen] = useState('');
  const { status, site, sites, mode, oauthAvailable } = connection;
  const cloudId = chosen || (sites[0]?.cloudId ?? '');

  const run = async (action: () => Promise<JiraConnection>) => {
    setError(null);
    setBusy(true);
    try {
      onChange(await action());
      setConfirming(false);
    } catch (reason) {
      setError(describeApiError(reason));
    } finally {
      setBusy(false);
    }
  };

  const connectLink = (label: string, variant: 'primary' | 'secondary' = 'primary') =>
    oauthAvailable && (
      <a href={`/api/jira/oauth/start?repo=${repoId}`} className={buttonClass(variant)}>
        {label}
      </a>
    );

  const disconnectButton = (
    <Button variant="ghost" onClick={() => setConfirming(true)} disabled={busy}>
      Desconectar
    </Button>
  );

  // Sin app OAuth ni conexión guardada no hay nada que ofrecer, salvo el aviso del token.
  if (!oauthAvailable && status === null && mode !== 'api_token') return null;

  return (
    <div className="space-y-3 rounded-xl border border-background-300 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-base">Cuenta de Atlassian</h3>
        {status === 'connected' && <Badge variant="success">Conectada</Badge>}
        {status === 'needs_reconnect' && <Badge variant="error">Hay que reconectar</Badge>}
        {status === 'needs_site' && <Badge variant="minor">Falta elegir el sitio</Badge>}
        {status === null && <Badge>Sin conectar</Badge>}
      </div>

      {outcome === 'ok' && status === 'connected' && (
        <Notice variant="success">Jira quedó conectado.</Notice>
      )}
      {outcome && outcome !== 'ok' && (
        <Notice variant="error">{OUTCOMES[outcome] ?? 'No se pudo conectar con Jira.'}</Notice>
      )}

      {site && (
        <p className="break-words text-text-600">
          Sitio: <strong className="font-bold text-text-900">{site.name}</strong> ·{' '}
          <a href={site.url} target="_blank" rel="noreferrer" className="underline">
            {site.url.replace('https://', '')}
          </a>
        </p>
      )}

      {status === null && (
        <p className="text-text-600">
          {mode === 'api_token'
            ? 'Se está usando el token de API del .env.'
            : 'Autoriza el acceso en Atlassian, sin generar ni copiar tokens.'}
          {mode === 'api_token' &&
            oauthAvailable &&
            ' Al conectar la cuenta, la conexión lo reemplaza.'}
        </p>
      )}

      {status === 'needs_reconnect' && (
        <Notice variant="warning">
          Atlassian rechazó la conexión guardada. Vuelve a conectarla para seguir leyendo Jira.
        </Notice>
      )}

      {connection.writeScopesMissing && (
        <Notice variant="warning">
          Hay repositorios con la escritura habilitada y la conexión solo puede leer. Reconecta para
          autorizar los cambios.
        </Notice>
      )}

      {status === 'needs_site' && (
        <SelectField
          label="Sitio de Jira"
          value={cloudId}
          options={sites.map((option) => ({
            value: option.cloudId,
            label: `${option.name} (${option.url.replace('https://', '')})`,
          }))}
          onChange={setChosen}
        />
      )}

      {error && !confirming && (
        <p role="alert" className="font-bold text-text-900">
          {error}
        </p>
      )}

      <div className="flex flex-wrap gap-2 empty:hidden">
        {status === null && connectLink('Conectar con Jira')}
        {status === 'needs_site' && (
          <Button
            onClick={() => void run(() => api.selectJiraSite(cloudId))}
            disabled={busy || cloudId === ''}
          >
            Usar este sitio
          </Button>
        )}
        {status === 'needs_reconnect' && connectLink('Reconectar')}
        {status === 'connected' &&
          connectLink('Reconectar', connection.writeScopesMissing ? 'primary' : 'secondary')}
        {status !== null && disconnectButton}
      </div>

      <Modal
        open={confirming}
        title="¿Desconectar Jira?"
        onClose={() => !busy && setConfirming(false)}
      >
        <div className="space-y-4">
          <p>
            Se borran los tokens guardados y ningún repositorio usa más esta conexión. Para quitar
            también el permiso en Atlassian, hazlo desde las apps conectadas de tu cuenta.
          </p>
          {error && <ErrorBox title="No se pudo desconectar">{error}</ErrorBox>}
          <div className="flex flex-wrap justify-end gap-3">
            <Button variant="secondary" onClick={() => setConfirming(false)} disabled={busy}>
              Cancelar
            </Button>
            <Button
              variant="danger"
              onClick={() => void run(() => api.disconnectJira())}
              disabled={busy}
            >
              {busy ? 'Desconectando…' : 'Sí, desconectar'}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
