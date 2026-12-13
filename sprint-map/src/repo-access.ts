import { z } from 'zod';
import {
  isToolEnabled,
  RepoName,
  RepoOwner,
  SprintMapSettings,
  type Repo,
} from '@atalaya/contracts';
import { AppError } from '@atalaya/core';
import type { GatewayClient } from './gateway-client.js';
import { TOOL_ID } from './tool.js';

/** `owner/nombre` de una query, como par validado. */
export const RepoParam = z
  .string()
  .transform((value) => value.split('/'))
  .pipe(z.tuple([RepoOwner, RepoName]));

/** Antes de tocar Jira: el repo está dado de alta, con la herramienta habilitada y vinculado. */
export async function openRepo(
  gateway: GatewayClient,
  [owner, name]: [string, string],
): Promise<Repo> {
  const found = await gateway.getRepo({ owner, name });
  if (!isToolEnabled(found.config, TOOL_ID)) {
    throw new AppError(
      'TOOL_DISABLED',
      `El mapa del sprint está deshabilitado en ${found.owner}/${found.name}.`,
      403,
    );
  }
  if (!found.config.jira) {
    throw new AppError(
      'JIRA_NOT_LINKED',
      'El repositorio no tiene un proyecto de Jira vinculado: elíjalo en su configuración.',
      400,
    );
  }
  return found;
}

/** La configuración guardada de la herramienta; si ya no es válida, la de por defecto. */
export function toolSettings(repo: Repo): SprintMapSettings {
  const saved = SprintMapSettings.safeParse(repo.config.tools[TOOL_ID]?.settings ?? {});
  return saved.success ? saved.data : SprintMapSettings.parse({});
}

export const fullName = (repo: Repo) => `${repo.owner}/${repo.name}`;
