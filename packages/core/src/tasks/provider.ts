import { JIRA_READ_SCOPES, jiraReconnectError } from '../jira/auth.js';
import {
  createJiraProvider,
  jiraOAuthApiUrl,
  type CreateJiraProviderOptions,
  type JiraFetch,
} from '../jira/client.js';
import { AppError } from '../lib/errors.js';
import type { TaskProvider } from './types.js';

/** Cliente HTTP del proveedor; las herramientas lo reemplazan en sus tests. */
export type TaskFetch = JiraFetch;

/**
 * El `TaskProvider` que usan las herramientas, con las credenciales que cada una lee en su
 * `config.ts`. Hoy el único proveedor es Jira.
 */
export function createTaskProvider(credentials: CreateJiraProviderOptions): TaskProvider {
  return createJiraProvider(credentials);
}

export interface DelegatedTaskProviderOptions {
  /** URL del sitio, para armar los enlaces. */
  siteUrl: string;
  /** Base de la API que entregó el dueño de la conexión. */
  apiUrl: string;
  /** Pide el token vigente: quien tiene la conexión lo guarda y lo renueva. */
  accessToken: () => Promise<string>;
  fetchFn?: TaskFetch;
  maxPages?: number;
}

/**
 * `TaskProvider` de solo lectura con un token OAuth ajeno (el que el gateway entrega a las
 * herramientas, ATAL-96). Ante un 401 vuelve a pedirlo; si es el mismo, hay que reconectar.
 */
export function createDelegatedTaskProvider(options: DelegatedTaskProviderOptions): TaskProvider {
  const { siteUrl, apiUrl, accessToken, fetchFn, maxPages } = options;
  const cloudId = apiUrl.split('/').pop() ?? '';
  // El token solo viaja a la API de Atlassian.
  if (!cloudId || apiUrl !== jiraOAuthApiUrl(cloudId)) {
    throw new AppError('JIRA_UNAVAILABLE', 'La conexión con Jira no es válida.', 502);
  }
  return createJiraProvider({
    baseUrl: siteUrl,
    ...(fetchFn ? { fetchFn } : {}),
    ...(maxPages ? { maxPages } : {}),
    oauth: {
      cloudId,
      accessToken,
      async refresh(used) {
        const next = await accessToken();
        if (next === used) throw jiraReconnectError();
        return next;
      },
      // No se informan; si falta alguno, Atlassian lo dice y se traduce igual.
      scopes: () => [...JIRA_READ_SCOPES, 'read:jira-user'],
    },
  });
}
