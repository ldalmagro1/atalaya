import { z } from 'zod';
import { JiraProjectKey, type JiraConfig, type RepoConfig } from '@atalaya/contracts';
import { AppError } from '../lib/errors.js';
import { translateJiraStatus } from './errors.js';
import { createIssueReader, DEFAULT_MAX_PAGES } from './issues.js';
import { getProjectOptions, listProjectBoards } from './options.js';
import { pendingOperations } from './pending.js';
import { createJiraRequest, type JiraFetch } from './request.js';
import type { JiraProject, JiraProvider } from './types.js';

export type { JiraFetch };

export interface CreateJiraProviderOptions {
  /** `https://<sitio>.atlassian.net`, sin barra final. */
  baseUrl: string;
  email: string;
  apiToken: string;
  /** Para inyectar un cliente falso en los tests; por defecto, `fetch` de Node. */
  fetchFn?: JiraFetch;
  timeoutMs?: number;
  /** Tope de páginas por búsqueda (`JIRA_MAX_PAGES`); por defecto 20. */
  maxPages?: number;
  /** Para los tests: espera entre reintentos de un 429. */
  sleep?: (ms: number) => Promise<void>;
}

const projectSchema = z.object({ key: z.string(), name: z.string() });

/** La clave va en la URL: una mal formada no llega a Jira. */
function validKey(key: string): string {
  if (!JiraProjectKey.safeParse(key).success) throw translateJiraStatus(404, key);
  return key;
}

function linkedJira(config: RepoConfig): JiraConfig {
  if (!config.jira) {
    throw new AppError(
      'JIRA_NOT_LINKED',
      'El repositorio no tiene un proyecto de Jira vinculado.',
      400,
    );
  }
  validKey(config.jira.projectKey);
  return config.jira;
}

/**
 * Cliente de la API REST de Jira con `fetch`. `packages/core/src/jira/` es el único lugar que
 * construye URLs de la API.
 */
export function createJiraProvider(options: CreateJiraProviderOptions): JiraProvider {
  const {
    baseUrl,
    email,
    apiToken,
    fetchFn = fetch,
    timeoutMs = 10_000,
    maxPages = DEFAULT_MAX_PAGES,
    sleep,
  } = options;
  if (!email || !apiToken || !baseUrl) throw new Error('Faltan credenciales de Jira');
  const authorization = `Basic ${Buffer.from(`${email}:${apiToken}`).toString('base64')}`;
  const request = createJiraRequest({ baseUrl, authorization, fetchFn, timeoutMs, sleep });
  const issues = createIssueReader({ request, baseUrl, maxPages });

  async function getProject(key: string): Promise<JiraProject> {
    const path = `/rest/api/3/project/${encodeURIComponent(validKey(key))}`;
    const project = await request.get(path, key, projectSchema);
    return { key: project.key, name: project.name };
  }

  return {
    ...pendingOperations(),
    getProject,
    async getOptions(projectKey) {
      // Primero el proyecto: así uno inexistente da el mismo error que `jira/check`.
      await getProject(projectKey);
      return getProjectOptions(request, projectKey);
    },
    async listBoards(config) {
      return listProjectBoards(request, linkedJira(config).projectKey);
    },
    async searchIssues(config, query, searchOptions) {
      return issues.searchIssues(linkedJira(config), query, searchOptions);
    },
    async getIssue(config, key) {
      return issues.getIssue(linkedJira(config), key);
    },
  };
}
