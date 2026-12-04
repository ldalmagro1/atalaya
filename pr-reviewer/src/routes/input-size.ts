import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import {
  PullInputSizeBody,
  RepoName,
  RepoOwner,
  type PullInputSizeResponse,
} from '@atalaya/contracts';
import { isIgnored, isMarkdown } from '../diff/filters.js';
import { fileBlock } from '../mcp/document.js';
import { documentChars } from '../mcp/parts.js';
import { loadFileContents } from '../pulls/contents.js';
import { openRepo, type RepoAccessOptions } from '../repo-access.js';
import { buildReviewInput } from '../reviews/review-input.js';
import type { ReviewStore } from '../reviews/store.js';

const PullParams = z.object({
  owner: RepoOwner,
  name: RepoName,
  number: z.coerce.number().int().positive(),
});

export interface InputSizeRoutesOptions extends RepoAccessOptions {
  store: ReviewStore;
  maxFileChars: number;
  maxInputChars: number;
}

/**
 * Cuánto mediría el pedido de revisión, para el contador de la web. Solo lee: no inicia ninguna
 * revisión ni devuelve contenido del PR.
 */
export const inputSizeRoutes: FastifyPluginAsync<InputSizeRoutesOptions> = async (app, options) => {
  const { store, maxFileChars, maxInputChars } = options;

  app.post(
    '/repos/:owner/:name/pulls/:number/input-size',
    async (request): Promise<PullInputSizeResponse> => {
      const { number, ...requested } = PullParams.parse(request.params);
      const body = PullInputSizeBody.parse(request.body ?? {});
      const { repo, provider, ref } = await openRepo(options, requested);
      const [pull, files] = await Promise.all([
        provider.getPull(ref, number),
        provider.listPullFiles(ref, number),
      ]);
      const wanted = body.files ? new Set(body.files) : null;
      const measured = files.filter(
        (file) => !isMarkdown(file) && (wanted ? wanted.has(file.filename) : !isIgnored(file)),
      );
      const base = await buildReviewInput({
        repo,
        provider,
        ref,
        store,
        pull,
        files,
        included: [],
        focusNote: null,
        maxFileChars,
      });
      const contents = await loadFileContents({
        provider,
        ref,
        headSha: pull.headSha,
        files: measured,
        maxChars: maxFileChars,
      });
      return {
        headSha: pull.headSha,
        maxChars: maxInputChars,
        baseChars: documentChars(base),
        files: measured.map((file, index) => ({
          filename: file.filename,
          // Más el salto de línea que lo une al resto del texto.
          chars: documentChars([fileBlock(file, contents[index]?.content ?? null)]) + 1,
        })),
      };
    },
  );
};
