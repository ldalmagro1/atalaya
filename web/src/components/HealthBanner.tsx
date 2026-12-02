import { usePlatform } from '../hooks/usePlatform';
import { Button } from './Button';
import { Notice } from './Notice';

/**
 * Avisa solo lo que hay que corregir según la salud agregada: el gateway no responde, hay
 * herramientas caídas o falta GitHub. El chequeo completo está en Configuración.
 */
export function HealthBanner() {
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

  if (loading && !data) return null;

  if (error || !data) {
    return (
      <Notice variant="error" action={retryButton}>
        <span className="font-bold">El gateway no responde.</span> Comprueba que esté en marcha (
        <span className="font-mono text-sm">npm run dev</span>).
      </Notice>
    );
  }

  const down = data.tools.filter((tool) => !tool.ok);

  if (down.length === 0 && data.githubConfigured) return null;

  return (
    <div className="space-y-2">
      {down.length > 0 && (
        <Notice variant="warning" action={retryButton}>
          <span className="font-bold">Herramientas que no responden:</span>{' '}
          {down.map((tool) => tool.id).join(', ')}.
        </Notice>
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
    </div>
  );
}
