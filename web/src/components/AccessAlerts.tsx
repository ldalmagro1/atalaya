import { useEffect, useState } from 'react';
import type { AccessAlert } from '@atalaya/contracts';
import { api } from '../api/client';
import { describeApiError } from '../api/errorMessages';
import { useAsync } from '../hooks/useAsync';
import { Button } from './Button';
import { Notice } from './Notice';

function explain({ kind, detail }: AccessAlert): { title: string; advice: string } {
  if (kind === 'missing_oauth') {
    return {
      title: 'Un pase del MCP llegó sin la marca «oauth».',
      advice:
        'La web podría estar aceptando pases de Claude Code. Desactiva Managed OAuth en la ' +
        'aplicación /mcp de Cloudflare, revoca las sesiones y revísalo antes de volver a usarlo.',
    };
  }
  return {
    title: `Intentó entrar una cuenta no autorizada (${detail}).`,
    advice:
      'Se rechazó el pedido, pero Cloudflare la dejó pasar: revisa las políticas de tus ' +
      'aplicaciones de Access y sus registros.',
  };
}

const when = (iso: string) => new Date(iso).toLocaleString('es-AR');

/** Alertas del control de acceso. Se vuelven a pedir al cambiar de página. */
export function AccessAlerts({ pathname }: { pathname: string }) {
  const loaded = useAsync((signal) => api.accessAlerts(signal), [pathname]);
  const [alerts, setAlerts] = useState<AccessAlert[]>([]);
  const [failure, setFailure] = useState<string | null>(null);

  useEffect(() => {
    if (loaded.data) setAlerts(loaded.data.alerts);
  }, [loaded.data]);

  const dismiss = async (id: number) => {
    setFailure(null);
    try {
      setAlerts((await api.dismissAccessAlert(id)).alerts);
    } catch (error) {
      setFailure(describeApiError(error as Error));
    }
  };

  return (
    <>
      {alerts.map((alert) => {
        const { title, advice } = explain(alert);
        return (
          <Notice
            key={alert.id}
            variant="warning"
            action={
              <Button
                variant="ghost"
                className="border border-secondary-500"
                onClick={() => void dismiss(alert.id)}
              >
                Descartar
              </Button>
            }
          >
            <span className="font-bold">{title}</span> {advice} Veces: {alert.occurrences}. Última:{' '}
            {when(alert.lastSeenAt)}.
          </Notice>
        );
      })}
      {failure && <Notice variant="error">No se pudo descartar la alerta. {failure}</Notice>}
    </>
  );
}
