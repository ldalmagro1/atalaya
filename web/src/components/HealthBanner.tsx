import { usePlatform } from '../hooks/usePlatform';
import { Button } from './Button';
import { Notice } from './Notice';
import { Spinner } from './Spinner';

/**
 * Muestra la salud agregada del gateway: si no responde, qué herramientas están caídas y qué
 * configuración falta. Con `problemsOnly` calla mientras no haya nada que corregir.
 */
export function HealthBanner({ problemsOnly = false }: { problemsOnly?: boolean }) {
  const { health, tools, repos, selected } = usePlatform();
  const { data, error, loading } = health;
  const retry = () => {
    health.reload();
    tools.reload();
    repos.reload();
    selected.reload();
  };
  const retryButton = (
    <Button variant="secondary" onClick={retry}>
      Reintentar
    </Button>
  );

  if (loading && !data) {
    if (problemsOnly) return null;
    return (
      <div className="rounded-xl border border-background-200 bg-background-100 p-3">
        <Spinner label="Comprobando el estado de la plataforma…" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <Notice variant="error" action={retryButton}>
        <span className="font-bold">El gateway no responde.</span> Comprueba que esté en marcha (
        <span className="font-mono text-sm">npm run dev</span>).
      </Notice>
    );
  }

  const down = data.tools.filter((tool) => !tool.ok);

  if (problemsOnly && down.length === 0 && data.githubConfigured) return null;

  return (
    <div className="space-y-2">
      {down.length > 0 ? (
        <Notice variant="warning" action={retryButton}>
          <span className="font-bold">Herramientas que no responden:</span>{' '}
          {down.map((tool) => tool.id).join(', ')}.
        </Notice>
      ) : (
        !problemsOnly && <Notice variant="success">Todas las herramientas responden.</Notice>
      )}
      {data.githubConfigured === false && (
        <div className="font-github">
          <Notice variant="warning">
            <span className="font-bold">Falta configurar GitHub.</span> Define{' '}
            <span className="font-mono text-sm">GITHUB_TOKEN</span> en el{' '}
            <span className="font-mono text-sm">.env</span> y reinicia el gateway.
          </Notice>
        </div>
      )}
      {!problemsOnly && data.jiraConfigured === false && (
        <Notice variant="info">
          Jira no está configurado. Por ahora ninguna herramienta lo necesita.
        </Notice>
      )}
    </div>
  );
}
