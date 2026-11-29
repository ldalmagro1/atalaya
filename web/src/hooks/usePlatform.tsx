import { createContext, useContext } from 'react';
import type { ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import type { HealthResponse, RepoListResponse, ToolsResponse } from '@atalaya/contracts';
import { api } from '../api/client';
import { useAsync, type AsyncState } from './useAsync';

export interface PlatformState {
  health: AsyncState<HealthResponse>;
  tools: AsyncState<ToolsResponse>;
  repos: AsyncState<RepoListResponse>;
}

const PlatformContext = createContext<PlatformState | null>(null);

/** Datos que comparten la barra de navegación y las páginas, pedidos una sola vez. */
export function PlatformProvider({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  // Los tres cambian por fuera de la página (una herramienta que cae, un repo agregado en otra
  // pestaña): se vuelven a pedir al cambiar de página, conservando lo anterior mientras tanto.
  const health = useAsync((signal) => api.health(signal), [pathname]);
  const tools = useAsync((signal) => api.tools(signal), [pathname]);
  const repos = useAsync((signal) => api.repos(signal), [pathname]);

  return (
    <PlatformContext.Provider value={{ health, tools, repos }}>{children}</PlatformContext.Provider>
  );
}

export function usePlatform(): PlatformState {
  const context = useContext(PlatformContext);
  if (!context) throw new Error('usePlatform debe usarse dentro de PlatformProvider');
  return context;
}
