import { z } from 'zod';
import { JiraProjectKey, type JiraConfig, type RepoConfig } from '@atalaya/contracts';
import { AppError } from '../lib/errors.js';
import type { JiraOAuthAuth } from './auth.js';
import { createEditingReader } from './editing.js';
import { translateJiraStatus } from './errors.js';
import { createHistoryReader } from './history.js';
import { createIssueReader, DEFAULT_MAX_PAGES } from './issues.js';
import { getProjectOptions, listProjectBoards } from './options.js';
import { createJiraRequest, type JiraFetch, type JiraRequest } from './request.js';
import { listBoardSprints } from './sprints.js';
import type { JiraProject, JiraProvider } from './types.js';
import { createIssueWriter } from './writes.js';

export type { JiraFetch };

interface CommonProviderOptions {
  /** `https://<sitio>.atlassian.net`, sin barra final: con ella se arman los enlaces. */
  baseUrl: string;
  /** Para inyectar un cliente falso en los tests; por defecto, `fetch` de Node. */
  fetchFn?: JiraFetch;
  timeoutMs?: number;
  /** Tope de páginas por búsqueda (`JIRA_MAX_PAGES`); por defecto 20. */
  maxPages?: number;
  /** Para los tests: espera entre reintentos de un 429. */
  sleep?: (ms: number) => Promise<void>;
}

/** Con token de API (`basic`) o con una conexión OAuth, que habla con `api.atlassian.com`. */
export type CreateJiraProviderOptions = CommonProviderOptions &
  (
    | { email: string; apiToken: string; oauth?: undefined }
    | { oauth: JiraOAuthAuth; email?: undefined; apiToken?: undefined }
  );

export const jiraOAuthApiUrl = (cloudId: string): string =>
  `https://api.atlassian.com/ex/jira/${encodeURIComponent(cloudId)}`;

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
  const { baseUrl, fetchFn = fetch, timeoutMs = 10_000, maxPages = DEFAULT_MAX_PAGES } = options;
  const { sleep, email, apiToken, oauth } = options;
  if (!baseUrl || (!oauth && (!email || !apiToken))) {
    throw new Error('Faltan credenciales de Jira');
  }
  const inner = createJiraRequest({
    baseUrl: oauth ? jiraOAuthApiUrl(oauth.cloudId) : baseUrl,
    authorization: oauth ?? `Basic ${Buffer.from(`${email}:${apiToken}`).toString('base64')}`,
    fetchFn,
    timeoutMs,
    sleep,
  });
  // Cuenta los pedidos a la API (sin sus reintentos de 429) para informar el costo del historial.
  let calls = 0;
  const request: JiraRequest = {
    error: inner.error,
    send(...args) {
      calls += 1;
      return inner.send(...args);
    },
    get(...args) {
      calls += 1;
      return inner.get(...args);
    },
  };
  const issues = createIssueReader({ request, baseUrl, maxPages });
  const history = createHistoryReader({ request, issues, calls: () => calls });

  async function getProject(key: string): Promise<JiraProject> {
    const path = `/rest/api/3/project/${encodeURIComponent(validKey(key))}`;
    const project = await request.get(path, key, projectSchema);
    return { key: project.key, name: project.name };
  }

  const writer = createIssueWriter({ request, issues });
  const editing = createEditingReader(request);

  return {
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
    async listSprints(config, listOptions) {
      return listBoardSprints(request, linkedJira(config), listOptions?.state);
    },
    async getSprintIssues(config, sprintId) {
      const { issues: found } = await issues.searchIssues(linkedJira(config), {
        scope: 'sprint',
        sprintId,
      });
      return found;
    },
    async getSprintHistory(config, historyOptions) {
      return history.getSprintHistory(linkedJira(config), historyOptions);
    },
    async listAssignableUsers(config) {
      return editing.listAssignableUsers(linkedJira(config));
    },
    async listTransitions(config, key) {
      return editing.listTransitions(linkedJira(config), key);
    },
    // Escritura (ATAL-49): solo la usa el servicio del gateway, tras confirmar en la web.
    async createIssue(config, draft) {
      return writer.createIssue(linkedJira(config), draft);
    },
    async updateIssue(config, key, changes) {
      return writer.updateIssue(linkedJira(config), key, changes);
    },
    async createLink(config, key, link) {
      return writer.createLink(linkedJira(config), key, link);
    },
    async deleteLink(config, key, link) {
      return writer.deleteLink(linkedJira(config), key, link);
    },
    async moveIssuesToSprint(config, sprintId, keys) {
      return writer.moveIssuesToSprint(linkedJira(config), sprintId, keys);
    },
    async moveIssuesToBacklog(config, keys) {
      return writer.moveIssuesToBacklog(linkedJira(config), keys);
    },
    async transitionIssue(config, key, statusName) {
      return writer.transitionIssue(linkedJira(config), key, statusName);
    },
  };
}
