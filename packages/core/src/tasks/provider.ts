import { createJiraProvider, type CreateJiraProviderOptions } from '../jira/client.js';
import type { TaskProvider } from './types.js';

/**
 * El `TaskProvider` que usan las herramientas, con las credenciales que cada una lee en su
 * `config.ts`. Hoy el único proveedor es Jira.
 */
export function createTaskProvider(credentials: CreateJiraProviderOptions): TaskProvider {
  return createJiraProvider(credentials);
}
