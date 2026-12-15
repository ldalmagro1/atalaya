import { usePlatform } from '../hooks/usePlatform';
import { isHidden } from '../tools/registry';
import { Button } from './Button';
import { Notice } from './Notice';

/**
 * Avisa solo lo que hay que corregir según la salud agregada: el gateway no responde o hay
 * herramientas caídas. GitHub lo avisa `GitHubStatusNotice`; el chequeo completo está en
 * Configuración.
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

  const down = data.tools.filter((tool) => !tool.ok && !isHidden(tool.id));

  if (down.length === 0) return null;

  return (
    <Notice variant="warning" action={retryButton}>
      <span className="font-bold">Herramientas que no responden:</span>{' '}
      {down.map((tool) => tool.id).join(', ')}.
    </Notice>
  );
}
