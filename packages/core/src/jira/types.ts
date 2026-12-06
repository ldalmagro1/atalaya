import type { JiraOptionsResponse } from '@atalaya/contracts';
import type { TaskProvider } from '../tasks/types.js';

/** Proyecto de Jira tal como lo usa Atalaya. */
export interface JiraProject {
  key: string;
  name: string;
}

/** Lo propio de Jira que necesita el gateway para configurar un repositorio. */
export interface JiraSetup {
  getProject(key: string): Promise<JiraProject>;
  /** Tableros, campos, tipos de vínculo y estados entre los que se elige la configuración. */
  getOptions(projectKey: string): Promise<JiraOptionsResponse>;
}

/**
 * Única forma de hablar con Jira: ningún archivo fuera de `packages/core/src/jira/` llama a su
 * API. Las implementaciones traducen los errores a `AppError`. Las herramientas no usan esta
 * interfaz, sino `TaskProvider`.
 */
export interface JiraProvider extends JiraSetup, TaskProvider {}
