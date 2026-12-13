import { z } from 'zod';
import {
  isToolEnabled,
  RepoName,
  RepoOwner,
  TraceMatrixSettings,
  type JiraConfig,
  type Repo,
} from '@atalaya/contracts';
import { AppError, type RepoProvider } from '@atalaya/core';
import type { GatewayClient } from './gateway-client.js';
import { TOOL_ID } from './tool.js';

/** `owner/nombre` como par validado. */
export const RepoParam = z
  .string()
  .transform((value) => value.split('/'))
  .pipe(z.tuple([RepoOwner, RepoName]));

export interface OpenedRepo {
  repo: Repo;
  /** Vinculado: de ahí salen la clave del proyecto y el patrón de ID. */
  jira: JiraConfig;
  provider: RepoProvider;
  settings: TraceMatrixSettings;
}

/**
 * Antes de tocar GitHub: el repo está dado de alta, con la herramienta habilitada, vinculado
 * a Jira (el patrón de ID es de ese vínculo) y hay token de GitHub.
 */
export async function openRepo(
  gateway: GatewayClient,
  provider: RepoProvider | null,
  [owner, name]: [string, string],
): Promise<OpenedRepo> {
  const repo = await gateway.getRepo({ owner, name });
  if (!isToolEnabled(repo.config, TOOL_ID)) {
    throw new AppError(
      'TOOL_DISABLED',
      `La matriz de trazabilidad está deshabilitada en ${repo.owner}/${repo.name}.`,
      403,
    );
  }
  if (!repo.config.jira) {
    throw new AppError(
      'JIRA_NOT_LINKED',
      'El repositorio no tiene un proyecto de Jira vinculado: elíjalo en su configuración.',
      400,
    );
  }
  if (!provider) {
    throw new AppError(
      'GITHUB_NOT_CONFIGURED',
      'Falta GITHUB_TOKEN: agréguelo al .env y reinicie Atalaya.',
      503,
    );
  }
  return { repo, jira: repo.config.jira, provider, settings: toolSettings(repo) };
}

/** La configuración guardada de la herramienta; si ya no es válida, la de por defecto. */
export function toolSettings(repo: Repo): TraceMatrixSettings {
  const saved = TraceMatrixSettings.safeParse(repo.config.tools[TOOL_ID]?.settings ?? {});
  return saved.success ? saved.data : TraceMatrixSettings.parse({});
}
