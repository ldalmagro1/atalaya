import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { AppError, checkJiraProject, type JiraSetup } from '@atalaya/core';
import {
  JiraCheckBody,
  type JiraCheckResult,
  type JiraOptionsResponse,
  type Repo,
} from '@atalaya/contracts';
import type { RepoStore } from '../repos/repo-store.js';
import { repoNotFound } from './repos.js';

/** Cliente de Jira vigente; `null` si faltan las credenciales. */
export interface JiraOptions {
  jira: () => JiraSetup | null;
  store: RepoStore;
}

const IdParams = z.object({ id: z.coerce.number().int().positive() });

function notConfigured(): AppError {
  return new AppError(
    'JIRA_NOT_CONFIGURED',
    'Faltan credenciales de Jira: conecte la cuenta desde la configuración del repositorio, o defina JIRA_BASE_URL, JIRA_EMAIL y JIRA_API_TOKEN y reinicie el gateway.',
    503,
  );
}

function notLinked(repo: Repo): AppError {
  return new AppError(
    'JIRA_NOT_LINKED',
    `El repositorio ${repo.owner}/${repo.name} no tiene un proyecto de Jira vinculado.`,
    400,
  );
}

/**
 * Rutas de Jira de un repositorio (se registran bajo `/api`). Solo leen de Jira y no guardan nada
 * en la config.
 *
 * - `POST /repos/:id/jira/check` comprueba la clave del body o, si no viene, la vinculada.
 * - `GET /repos/:id/jira/options` lista lo que se puede elegir para el proyecto vinculado.
 */
export const jiraRoutes: FastifyPluginAsync<JiraOptions> = async (app, { jira, store }) => {
  /** Credenciales y repositorio, en ese orden de error. */
  function context(id: number): { jira: JiraSetup; repo: Repo } {
    const live = jira();
    if (!live) throw notConfigured();
    const repo = store.get(id);
    if (!repo) throw repoNotFound(id);
    return { jira: live, repo };
  }

  app.post('/repos/:id/jira/check', async (request): Promise<JiraCheckResult> => {
    const { id } = IdParams.parse(request.params);
    const body = JiraCheckBody.parse(request.body ?? {});
    const { jira, repo } = context(id);
    const projectKey = body.projectKey ?? repo.config.jira?.projectKey;
    if (!projectKey) throw notLinked(repo);
    return checkJiraProject(jira, projectKey);
  });

  app.get('/repos/:id/jira/options', async (request): Promise<JiraOptionsResponse> => {
    const { id } = IdParams.parse(request.params);
    const { jira, repo } = context(id);
    if (!repo.config.jira) throw notLinked(repo);
    return jira.getOptions(repo.config.jira.projectKey);
  });
};
