import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import {
  RepoName,
  RepoOwner,
  type PullDetailResponse,
  type PullListResponse,
} from '@atalaya/contracts';
import { isIgnored, isMarkdown } from '../diff/filters.js';
import { openRepo, type RepoAccessOptions } from '../repo-access.js';

const RepoParams = z.object({ owner: RepoOwner, name: RepoName });
const PullParams = RepoParams.extend({ number: z.coerce.number().int().positive() });

/** Lectura de pull requests para la web (vía el proxy del gateway). */
export const pullRoutes: FastifyPluginAsync<RepoAccessOptions> = async (app, options) => {
  app.get('/repos/:owner/:name/pulls', async (request): Promise<PullListResponse> => {
    const { provider, ref } = await openRepo(options, RepoParams.parse(request.params));
    return { pulls: await provider.listOpenPulls(ref) };
  });

  app.get('/repos/:owner/:name/pulls/:number', async (request): Promise<PullDetailResponse> => {
    const { number, ...requested } = PullParams.parse(request.params);
    const { provider, ref } = await openRepo(options, requested);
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
        deliverable: !isMarkdown(file),
      })),
    };
  });
};
