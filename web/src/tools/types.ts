import type { Repo } from '@atalaya/contracts';
import type { ComponentType } from 'react';
import type { RouteObject } from 'react-router-dom';

export interface RepoTabProps {
  repo: Repo;
}

export interface RepoTabDef {
  /** Va en `?tab=`, así que no se repite entre herramientas. */
  id: string;
  label: string;
  component: ComponentType<RepoTabProps>;
}

export interface WebToolModule {
  /** Igual al id del registro del gateway, p. ej. `pr_reviewer`. */
  toolId: string;
  /** Se montan bajo `/tools/:toolId/`. */
  routes?: RouteObject[];
  /** Pestañas en `/repos/:id`. */
  repoTabs?: RepoTabDef[];
  /** Página propia de la herramienta, si tiene, relativa a `/tools/:toolId/` (`''` es la raíz). */
  navPath?: string;
  /** Formulario de sus settings en la configuración del repo. */
  SettingsComponent?: ComponentType<{
    repo: Repo;
    settings: unknown;
    onChange: (settings: unknown) => void;
  }>;
}
