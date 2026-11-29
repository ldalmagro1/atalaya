import { NavLink } from 'react-router-dom';
import type { HealthResponse, ToolsResponse } from '@atalaya/contracts';
import { usePlatform } from '../hooks/usePlatform';
import { webTools } from '../tools/registry';

type ToolStatus = 'up' | 'down' | 'unknown';

const STATUS: Record<ToolStatus, { label: string; dot: string }> = {
  up: { label: 'disponible', dot: 'bg-accent-500' },
  down: { label: 'sin respuesta', dot: 'bg-red-600 dark:bg-red-400' },
  unknown: { label: 'estado desconocido', dot: 'bg-slate-400 dark:bg-slate-500' },
};

interface ToolItem {
  id: string;
  name: string;
  status: ToolStatus;
}

/**
 * Las herramientas del gateway con su estado. `GET /api/tools` omite las que no responden, así que
 * esas se suman desde la salud, con el id como nombre.
 */
function listTools(tools: ToolsResponse | null, health: HealthResponse | null): ToolItem[] {
  const names = new Map((tools?.tools ?? []).map((tool) => [tool.id, tool.name]));
  const states = new Map((health?.tools ?? []).map((tool) => [tool.id, tool.ok]));
  const ids = new Set([...names.keys(), ...states.keys()]);
  return [...ids].map((id) => {
    const ok = states.get(id);
    const status = ok === undefined ? 'unknown' : ok ? 'up' : 'down';
    return { id, name: names.get(id) ?? id, status };
  });
}

function toolPath(id: string): string | null {
  const navPath = webTools.find((tool) => tool.toolId === id)?.navPath;
  return navPath === undefined ? null : `/tools/${id}/${navPath.replace(/^\/+/, '')}`;
}

export function ToolNav() {
  const { tools, health } = usePlatform();
  // Con un error, la salud anterior ya no vale: el estado pasa a desconocido.
  const items = listTools(tools.data, health.error ? null : health.data);
  const loading = tools.loading || health.loading;

  return (
    <nav aria-label="Herramientas" className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <span className="text-sm font-bold text-text-600">Herramientas</span>
      {items.length === 0 ? (
        <span className="text-sm text-text-600">{loading ? 'Cargando…' : 'No disponibles'}</span>
      ) : (
        <ul className="flex flex-wrap items-center gap-2">
          {items.map((item) => {
            const path = toolPath(item.id);
            const { label, dot } = STATUS[item.status];
            const content = (
              <>
                <span aria-hidden="true" className={`h-2 w-2 rounded-full ${dot}`} />
                {item.name}
                <span className={item.status === 'up' ? 'sr-only' : 'text-sm text-text-600'}>
                  ({label})
                </span>
              </>
            );
            return (
              <li key={item.id} title={`${item.name}: ${label}`}>
                {path ? (
                  <NavLink
                    to={path}
                    className={({ isActive }) =>
                      `inline-flex items-center gap-2 rounded-xl px-3 py-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 ${
                        isActive
                          ? 'bg-background-200 font-bold text-text-900'
                          : 'text-accent-600 hover:bg-background-200'
                      }`
                    }
                  >
                    {content}
                  </NavLink>
                ) : (
                  <span className="inline-flex items-center gap-2 px-3 py-2 text-text-800">
                    {content}
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </nav>
  );
}
