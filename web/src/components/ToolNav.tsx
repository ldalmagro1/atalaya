import { Link, useSearchParams } from 'react-router-dom';
import type { HealthResponse, RepoDetailView, ToolsResponse } from '@atalaya/contracts';
import { usePlatform } from '../hooks/usePlatform';
import { isHidden } from '../tools/registry';

interface ToolItem {
  id: string;
  name: string;
  /** Por qué no se puede abrir; `null` si se puede. */
  blocked: 'sin respuesta' | 'no habilitada' | null;
}

/**
 * Las herramientas del gateway para el repo elegido. `GET /api/tools` omite las que no responden,
 * así que esas se suman desde la salud, con el id como nombre. Solo se abren las habilitadas.
 */
function listTools(
  repo: RepoDetailView,
  tools: ToolsResponse | null,
  health: HealthResponse | null,
): ToolItem[] {
  const names = new Map((tools?.tools ?? []).map((tool) => [tool.id, tool.name]));
  const states = new Map((health?.tools ?? []).map((tool) => [tool.id, tool.ok]));
  const ids = new Set([...names.keys(), ...states.keys()]);
  return [...ids]
    .filter((id) => !isHidden(id))
    .map((id) => {
      const config = repo.toolsResolved?.[id];
      const down = states.get(id) === false || config?.unavailable === true;
      const blocked = down ? 'sin respuesta' : config?.enabled ? null : 'no habilitada';
      return { id, name: names.get(id) ?? id, blocked };
    });
}

const itemClass = 'inline-flex items-center rounded-xl px-3 py-2 text-base';

/** Selector de herramienta de la barra: solo existe con un repositorio elegido. */
export function ToolNav() {
  const { selected, tools, health } = usePlatform();
  const [searchParams] = useSearchParams();
  if (!selected.repo) return null;

  const { repo } = selected;
  // Con un error, la salud anterior ya no vale.
  const items = listTools(repo, tools.data, health.error ? null : health.data);
  const current = searchParams.get('tool');

  return (
    <nav aria-label="Herramientas">
      <ul className="flex flex-wrap items-center gap-1">
        {items.map(({ id, name, blocked }) => (
          <li key={id}>
            {blocked ? (
              <span
                aria-disabled="true"
                title={`${name}: ${blocked}${blocked === 'no habilitada' ? ' en este repositorio' : ''}`}
                className={`${itemClass} cursor-not-allowed text-text-600 opacity-50`}
              >
                {name}
                <span className="sr-only"> ({blocked})</span>
              </span>
            ) : (
              <Link
                to={`/repos/${repo.id}?tool=${id}`}
                aria-current={current === id ? 'page' : undefined}
                className={`${itemClass} focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 ${
                  current === id
                    ? 'bg-background-200 font-bold text-text-900'
                    : 'text-text-800 hover:bg-background-200'
                }`}
              >
                {name}
              </Link>
            )}
          </li>
        ))}
      </ul>
    </nav>
  );
}
