import { createContext, useContext } from 'react';
import type { ReactNode } from 'react';
import { useLocation, useMatch } from 'react-router-dom';
import type {
  HealthResponse,
  InstanceInfo,
  RepoDetailView,
  RepoListResponse,
  ToolsResponse,
} from '@atalaya/contracts';
import { api } from '../api/client';
import { useAsync, type AsyncState } from './useAsync';

/** El repositorio de las rutas `/repos/:id/…`, ya cargado, fallido o todavía en camino. */
export interface SelectedRepo {
  /** `null` fuera de las páginas de un repo o si el id no es un entero positivo. */
  id: number | null;
  repo: RepoDetailView | null;
  error: Error | null;
  reload: () => void;
}

export interface PlatformState {
  health: AsyncState<HealthResponse>;
  tools: AsyncState<ToolsResponse>;
  /** Lo propio de esta instalación (dominio publicado, hora de actualización); no cambia en la sesión. */
  instance: AsyncState<InstanceInfo>;
  repos: AsyncState<RepoListResponse>;
  selected: SelectedRepo;
}

const PlatformContext = createContext<PlatformState | null>(null);

/** Id de la ruta como entero positivo; `null` si no lo es. */
export function parseRepoId(value: string | undefined): number | null {
  if (!value || !/^[1-9]\d*$/.test(value)) return null;
  const id = Number(value);
  return Number.isSafeInteger(id) ? id : null;
}

function useSelectedRepo(): SelectedRepo {
  const id = parseRepoId(useMatch('/repos/:id/*')?.params.id);
  // El resultado lleva su id: así nunca se muestra el de un repo anterior mientras llega el nuevo.
  const { data, reload } = useAsync(
    async (signal) => {
      if (id === null) return null;
      try {
        return { id, repo: await api.repo(id, signal), error: null };
      } catch (reason) {
        return { id, repo: null, error: reason as Error };
      }
    },
    [id],
  );
  const current = data && data.id === id ? data : null;
  return { id, repo: current?.repo ?? null, error: current?.error ?? null, reload };
}

/** Datos que comparten la barra de navegación y las páginas, pedidos una sola vez. */
export function PlatformProvider({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  // Los tres cambian por fuera de la página (una herramienta que cae, un repo agregado en otra
  // pestaña): se vuelven a pedir al cambiar de página, conservando lo anterior mientras tanto.
  const health = useAsync((signal) => api.health(signal), [pathname]);
  const tools = useAsync((signal) => api.tools(signal), [pathname]);
  const repos = useAsync((signal) => api.repos(signal), [pathname]);
  const instance = useAsync((signal) => api.instanceInfo(signal));
  const selected = useSelectedRepo();

  return (
    <PlatformContext.Provider value={{ health, tools, instance, repos, selected }}>
      {children}
    </PlatformContext.Provider>
  );
}

export function usePlatform(): PlatformState {
  const context = useContext(PlatformContext);
  if (!context) throw new Error('usePlatform debe usarse dentro de PlatformProvider');
  return context;
}
