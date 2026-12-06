import type { PullDetail, PullFile, RepoProvider, RepoRef } from '@atalaya/core';
import type { Repo } from '@atalaya/contracts';
import { isIgnored, isMarkdown } from '../diff/filters.js';
import { reviewDocument } from '../mcp/document.js';
import type { Block } from '../mcp/parts.js';
import { loadFileContents } from '../pulls/contents.js';
import { relatedHistory } from './history.js';
import { loadPreviousReview } from './previous.js';
import type { ReviewStore } from './store.js';

export interface ReviewInputOptions {
  repo: Repo;
  provider: RepoProvider;
  ref: RepoRef;
  store: ReviewStore;
  pull: PullDetail;
  /** Todos los archivos del PR. */
  files: PullFile[];
  /** Los que se entregan. */
  included: PullFile[];
  focusNote: string | null;
  maxFileChars: number;
}

/** El texto que recibe Claude para unos archivos: lo usan la herramienta MCP y la medición. */
export async function buildReviewInput(options: ReviewInputOptions): Promise<Block[]> {
  const { repo, provider, ref, store, pull, files, included, focusNote } = options;
  const contents = await loadFileContents({
    provider,
    ref,
    headSha: pull.headSha,
    files: included,
    maxChars: options.maxFileChars,
  });
  const previous = await loadPreviousReview({ store, provider, ref, pull });
  // La revisión anterior de este mismo PR va en su propio bloque, con más detalle.
  const otherPulls = store.acceptedHistory(ref).filter((review) => review.prNumber !== pull.number);
  const history = relatedHistory(otherPulls, {
    // Un lockfile compartido no vincula dos PRs, salvo que se haya pedido revisarlo. El Markdown
    // no vincula nunca: archivos como un registro de decisiones cambian en casi todos.
    files: new Set(
      [...included, ...files.filter((file) => !isIgnored(file))]
        .filter((file) => !isMarkdown(file))
        .map((file) => file.filename),
    ),
    title: pull.title,
    body: pull.body,
  });
  return reviewDocument({
    context: repo.config.context,
    pull,
    history,
    previous,
    focusNote,
    files: included,
    contents,
  });
}
