import { isToolEnabled, type Repo } from '@atalaya/contracts';
import { AppError, type RepoProvider, type RepoRef } from '@atalaya/core';
import type { GatewayClient } from './gateway-client.js';
import { TOOL_ID } from './tool.js';

export interface RepoAccessOptions {
  gateway: GatewayClient;
  /** Lectura de GitHub; `null` si no hay `GITHUB_TOKEN`. */
  repoProvider: RepoProvider | null;
}

export interface OpenedRepo {
  repo: Repo;
  provider: RepoProvider;
  /** Con las mayúsculas que guarda el gateway. */
  ref: RepoRef;
}

/** Antes de tocar GitHub: el repo está dado de alta y la herramienta, habilitada en él. */
export async function openRepo(
  { gateway, repoProvider }: RepoAccessOptions,
  requested: RepoRef,
): Promise<OpenedRepo> {
  const repo = await gateway.getRepo(requested);
  if (!isToolEnabled(repo.config, TOOL_ID)) {
    throw new AppError(
      'TOOL_DISABLED',
      `El revisor de PR está deshabilitado en ${repo.owner}/${repo.name}.`,
      403,
    );
  }
  if (!repoProvider) {
    throw new AppError(
      'GITHUB_NOT_CONFIGURED',
      'Falta GITHUB_TOKEN: agréguelo al .env y reinicie Atalaya.',
      503,
    );
  }
  return { repo, provider: repoProvider, ref: { owner: repo.owner, name: repo.name } };
}
