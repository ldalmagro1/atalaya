import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import {
  RepoName,
  RepoOwner,
  isToolEnabled,
  type PullDetailResponse,
  type PullListResponse,
} from '@atalaya/contracts';
import { AppError, type RepoProvider, type RepoRef } from '@atalaya/core';
import { isIgnored } from '../diff/filters.js';
import type { GatewayClient } from '../gateway-client.js';
import { TOOL_ID } from '../tool.js';

const RepoParams = z.object({ owner: RepoOwner, name: RepoName });
const PullParams = RepoParams.extend({ number: z.coerce.number().int().positive() });

export interface PullRoutesOptions {
  gateway: GatewayClient;
  /** Lectura de GitHub; `null` si no hay `GITHUB_TOKEN`. */
  repoProvider: RepoProvider | null;
}

/** Lectura de pull requests para la web (vía el proxy del gateway). */
export const pullRoutes: FastifyPluginAsync<PullRoutesOptions> = async (app, options) => {
  const { gateway, repoProvider } = options;

  /** Antes de tocar GitHub: el repo está dado de alta y la herramienta, habilitada en él. */
  const openRepo = async (requested: RepoRef) => {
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
    return { provider: repoProvider, ref: { owner: repo.owner, name: repo.name } };
  };

  app.get('/repos/:owner/:name/pulls', async (request): Promise<PullListResponse> => {
    const { provider, ref } = await openRepo(RepoParams.parse(request.params));
    return { pulls: await provider.listOpenPulls(ref) };
  });

  app.get('/repos/:owner/:name/pulls/:number', async (request): Promise<PullDetailResponse> => {
    const { number, ...requested } = PullParams.parse(request.params);
    const { provider, ref } = await openRepo(requested);
    const [pull, files] = await Promise.all([
      provider.getPull(ref, number),
      provider.listPullFiles(ref, number),
    ]);
    return {
      ...pull,
      files: files.map((file) => ({
        filename: file.filename,
        status: file.status,
        additions: file.additions,
        deletions: file.deletions,
        patchChars: file.patch?.length ?? 0,
        ignored: isIgnored(file),
      })),
    };
  });
};
