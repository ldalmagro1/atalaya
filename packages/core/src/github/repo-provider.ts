import { RepoName, RepoOwner } from '@atalaya/contracts';
import { z } from 'zod';
import type { Db } from '../db/open.js';
import { AppError } from '../lib/errors.js';
import { GitHubCache } from './cache.js';
import type { GitHubApi } from './client.js';
import { classifyGitHubError, translateGitHubError } from './errors.js';
import type {
  BranchSummary,
  CappedList,
  CommitComparison,
  CommitSummary,
  InlineComment,
  PullDetail,
  PullFile,
  PullRequestSummary,
  PullSummary,
  RepoProvider,
  RepoRef,
  RepoTree,
} from './types.js';

const PULLS_PER_PAGE = 50;
const FILES_PER_PAGE = 100;
const MAX_FILE_PAGES = 3;
const COMPARE_PER_PAGE = 100;
const MAX_COMPARE_PAGES = 3;
/** Ramas, commits y PRs de todos los estados: páginas de 100, hasta 1.000 de cada uno. */
const LIST_PER_PAGE = 100;
const MAX_LIST_PAGES = 10;
/** GitHub no entrega más de 250 commits de un PR. */
const MAX_PULL_COMMITS = 250;
const MAX_PULL_COMMIT_PAGES = 3;
/** Igual que `getFileContent`: GitHub no entrega el contenido de un archivo más grande. */
export const MAX_BLOB_BYTES = 1024 * 1024;

// --- Entrada de quien llama ---

const Ref = z.object({ owner: RepoOwner, name: RepoName });
const PullNumber = z.number().int().positive();
/** Sha completo: un nombre de rama cambia y no se puede cachear sin vencimiento. */
const Sha = z
  .string()
  .regex(/^([0-9a-f]{40}|[0-9a-f]{64})$/i, 'debe ser un sha completo de commit');
/** Sin segmentos `.` o `..`, que cambiarían la URL que se pide a GitHub. */
const FilePath = z
  .string()
  .min(1)
  .refine((path) => path.split('/').every((part) => part !== '.' && part !== '..'), {
    message: 'ruta de archivo inválida',
  });
/** Git no admite `..` en un nombre de rama; tampoco segmentos `.`, que cambiarían la URL. */
const BranchName = z
  .string()
  .min(1)
  .max(255)
  .refine((name) => !name.includes('..') && name.split('/').every((part) => part !== '.'), {
    message: 'nombre de rama inválido',
  });
/** Las claves desconocidas se descartan: a GitHub solo llega lo que figura aquí. */
const Comment = z.object({
  path: z.string().min(1),
  line: z.number().int().positive(),
  side: z.literal('RIGHT'),
  start_line: z.number().int().positive().optional(),
  start_side: z.literal('RIGHT').optional(),
  body: z.string().min(1),
}) satisfies z.ZodType<InlineComment>;
const ReviewInput = z.object({ commitId: Sha, body: z.string(), comments: z.array(Comment) });
const CommitsOptions = z.object({ ref: Sha, since: z.iso.datetime({ offset: true }).optional() });
const PullRequestsOptions = z.object({ state: z.literal('all') });

// --- Respuestas de GitHub (dato de un tercero) y su forma en la caché ---

const RepoPayload = z.object({ defaultBranch: z.string(), htmlUrl: z.string() });

const PullSummaryPayload = z.object({
  number: z.number(),
  title: z.string(),
  author: z.string(),
  updatedAt: z.string(),
  htmlUrl: z.string(),
}) satisfies z.ZodType<PullSummary>;

const PullDetailPayload = PullSummaryPayload.extend({
  body: z.string().nullable(),
  headSha: z.string(),
  baseSha: z.string(),
  headRef: z.string(),
  baseRef: z.string(),
}) satisfies z.ZodType<PullDetail>;

const PullFilePayload = z.object({
  filename: z.string(),
  status: z.enum(['added', 'modified', 'removed', 'renamed', 'copied', 'changed', 'unchanged']),
  additions: z.number(),
  deletions: z.number(),
  patch: z.string().nullable(),
}) satisfies z.ZodType<PullFile>;

const ContentPayload = z.object({ content: z.string().nullable() });

const BranchPayload = z.object({
  name: z.string(),
  sha: z.string(),
}) satisfies z.ZodType<BranchSummary>;

const CommitPayload = z.object({
  sha: z.string(),
  message: z.string(),
  htmlUrl: z.string(),
  parents: z.array(z.string()),
}) satisfies z.ZodType<CommitSummary>;

const CommitListPayload = z.object({
  items: z.array(CommitPayload),
  truncated: z.boolean(),
}) satisfies z.ZodType<CappedList<CommitSummary>>;

const PullRequestPayload = PullSummaryPayload.extend({
  state: z.enum(['open', 'closed']),
  merged: z.boolean(),
  body: z.string().nullable(),
  headRef: z.string(),
  headSha: z.string(),
  baseRef: z.string(),
  mergeCommitSha: z.string().nullable(),
}) satisfies z.ZodType<PullRequestSummary>;

const TreePayload = z.object({
  files: z.array(z.object({ path: z.string(), sha: z.string(), size: z.number() })),
  truncated: z.boolean(),
}) satisfies z.ZodType<RepoTree>;

const RawRepo = z
  .object({ default_branch: z.string(), html_url: z.string() })
  .transform((repo) => ({ defaultBranch: repo.default_branch, htmlUrl: repo.html_url }));

const rawPullShape = {
  number: z.number(),
  title: z.string(),
  // GitHub devuelve `null` si la cuenta del autor ya no existe.
  user: z.object({ login: z.string() }).nullable(),
  updated_at: z.string(),
  html_url: z.string(),
};
const toSummary = (pull: z.infer<z.ZodObject<typeof rawPullShape>>): PullSummary => ({
  number: pull.number,
  title: pull.title,
  author: pull.user?.login ?? 'ghost',
  updatedAt: pull.updated_at,
  htmlUrl: pull.html_url,
});
const RawPullSummary = z.object(rawPullShape).transform(toSummary);

const RawPullDetail = z
  .object({
    ...rawPullShape,
    body: z.string().nullable(),
    head: z.object({ sha: z.string(), ref: z.string() }),
    base: z.object({ sha: z.string(), ref: z.string() }),
  })
  .transform((pull) => ({
    ...toSummary(pull),
    body: pull.body,
    headSha: pull.head.sha,
    baseSha: pull.base.sha,
    headRef: pull.head.ref,
    baseRef: pull.base.ref,
  }));

const RawPullFile = z
  .object({
    filename: z.string(),
    status: PullFilePayload.shape.status,
    additions: z.number(),
    deletions: z.number(),
    patch: z.string().optional(),
  })
  .transform((file) => ({ ...file, patch: file.patch ?? null }));

const RawComparison = z.object({
  status: z.enum(['identical', 'ahead', 'behind', 'diverged']),
  ahead_by: z.number().int().nonnegative(),
  commits: z.array(z.object({ sha: z.string(), commit: z.object({ message: z.string() }) })),
  files: z.array(RawPullFile).optional(),
});

const RawBranch = z
  .object({ name: z.string(), commit: z.object({ sha: z.string() }) })
  .transform((branch) => ({ name: branch.name, sha: branch.commit.sha }));

const RawCommit = z
  .object({
    sha: z.string(),
    html_url: z.string(),
    commit: z.object({ message: z.string() }),
    parents: z.array(z.object({ sha: z.string() })).default([]),
  })
  .transform((commit) => ({
    sha: commit.sha,
    message: commit.commit.message,
    htmlUrl: commit.html_url,
    parents: commit.parents.map((parent) => parent.sha),
  }));

const RawPullRequest = z
  .object({
    ...rawPullShape,
    state: z.enum(['open', 'closed']),
    merged_at: z.string().nullable(),
    body: z.string().nullable(),
    head: z.object({ ref: z.string(), sha: z.string() }),
    base: z.object({ ref: z.string() }),
    merge_commit_sha: z.string().nullish(),
  })
  .transform((pull) => ({
    ...toSummary(pull),
    state: pull.state,
    merged: pull.merged_at !== null,
    body: pull.body,
    headRef: pull.head.ref,
    headSha: pull.head.sha,
    baseRef: pull.base.ref,
    mergeCommitSha: pull.merge_commit_sha ?? null,
  }));

/** Solo los blobs: las carpetas (`tree`) y los submódulos (`commit`) se descartan. */
const RawTree = z
  .object({
    tree: z.array(
      z.object({
        path: z.string(),
        type: z.string(),
        sha: z.string(),
        size: z.number().optional(),
      }),
    ),
    truncated: z.boolean(),
  })
  .transform((tree) => ({
    files: tree.tree
      .filter((entry) => entry.type === 'blob')
      .map(({ path, sha, size }) => ({ path, sha, size: size ?? 0 })),
    truncated: tree.truncated,
  }));

const RawBlob = z.object({ encoding: z.string(), content: z.string(), size: z.number() });

/** Un submódulo o un enlace simbólico llegan sin `encoding` ni `content`. */
const RawContent = z.object({
  type: z.string(),
  encoding: z.string().optional(),
  content: z.string().optional(),
});

const Response = z.object({
  data: z.unknown(),
  headers: z.object({ etag: z.string().optional() }).optional(),
});

const RawReview = z.object({ data: z.object({ html_url: z.string() }) });

function statusOf(error: unknown): unknown {
  return typeof error === 'object' && error !== null
    ? (error as { status?: unknown }).status
    : undefined;
}

/** Contenido de un archivo en la respuesta de `repos.getContent`; `null` si no lo trae. */
function decodeContent(data: unknown): string | null {
  // Una carpeta llega como lista.
  if (Array.isArray(data)) return null;
  const { type, encoding, content } = RawContent.parse(data);
  // Con más de 1 MB GitHub responde `encoding: 'none'` y sin contenido.
  if (type !== 'file' || encoding !== 'base64' || content === undefined) return null;
  return Buffer.from(content, 'base64').toString('utf8');
}

/** `owner/name:` en minúsculas (GitHub no distingue mayúsculas en ellos). */
const repoPrefix = (ref: RepoRef) => `${ref.owner}/${ref.name}:`.toLowerCase();

const params = (ref: RepoRef) => ({ owner: ref.owner, repo: ref.name });

/**
 * `RepoProvider` sobre GitHub, con caché local en `core_gh_cache` (requiere `runCoreMigrations`).
 * Las listas y los detalles se piden con `If-None-Match`; el contenido por sha es inmutable.
 */
export class GitHubRepoProvider implements RepoProvider {
  readonly #api: GitHubApi;
  readonly #cache: GitHubCache;

  constructor(octokit: GitHubApi, db: Db) {
    this.#api = octokit;
    this.#cache = new GitHubCache(db);
  }

  async getRepo(ref: RepoRef): Promise<{ defaultBranch: string; htmlUrl: string }> {
    const repo = Ref.parse(ref);
    return this.#conditional(`${repoPrefix(repo)}repo`, RepoPayload, RawRepo, (headers) =>
      this.#api.repos.get({ ...params(repo), headers }),
    );
  }

  async getReadme(ref: RepoRef): Promise<string | null> {
    const repo = Ref.parse(ref);
    try {
      const { content } = await this.#conditional(
        `${repoPrefix(repo)}readme`,
        ContentPayload,
        z.unknown().transform((data) => ({ content: decodeContent(data) })),
        (headers) => this.#api.repos.getContent({ ...params(repo), path: 'README.md', headers }),
      );
      return content;
    } catch (error) {
      // GitHub responde igual si el archivo no está y si el token no puede leerlo.
      if (error instanceof AppError && error.code === 'REPO_NOT_FOUND_OR_NO_ACCESS') return null;
      throw error;
    }
  }

  async listOpenPulls(ref: RepoRef): Promise<PullSummary[]> {
    const repo = Ref.parse(ref);
    return this.#conditional(
      `${repoPrefix(repo)}pulls`,
      z.array(PullSummaryPayload),
      z.array(RawPullSummary),
      (headers) =>
        this.#api.pulls.list({
          ...params(repo),
          state: 'open',
          sort: 'updated',
          direction: 'desc',
          per_page: PULLS_PER_PAGE,
          headers,
        }),
    );
  }

  async getPull(ref: RepoRef, number: number): Promise<PullDetail> {
    const repo = Ref.parse(ref);
    const pull_number = PullNumber.parse(number);
    return this.#conditional(
      `${repoPrefix(repo)}pull:${pull_number}`,
      PullDetailPayload,
      RawPullDetail,
      (headers) => this.#api.pulls.get({ ...params(repo), pull_number, headers }),
    );
  }

  async listPullFiles(ref: RepoRef, number: number): Promise<PullFile[]> {
    const repo = Ref.parse(ref);
    const pull_number = PullNumber.parse(number);
    const files: PullFile[] = [];
    // Cada página tiene su propio ETag.
    for (let page = 1; page <= MAX_FILE_PAGES; page += 1) {
      const batch = await this.#conditional(
        `${repoPrefix(repo)}files:${pull_number}:${page}`,
        z.array(PullFilePayload),
        z.array(RawPullFile),
        (headers) =>
          this.#api.pulls.listFiles({
            ...params(repo),
            pull_number,
            per_page: FILES_PER_PAGE,
            page,
            headers,
          }),
      );
      files.push(...batch);
      if (batch.length < FILES_PER_PAGE) break;
    }
    return files;
  }

  async getFileContent(ref: RepoRef, path: string, sha: string): Promise<string | null> {
    const repo = Ref.parse(ref);
    const filePath = FilePath.parse(path);
    const commit = Sha.parse(sha).toLowerCase();
    const key = `${repoPrefix(repo)}content:${commit}:${filePath}`;
    const cached = this.#cache.read(key, ContentPayload);
    if (cached) return cached.payload.content;

    let content: string | null;
    try {
      const response = await this.#api.repos.getContent({
        ...params(repo),
        path: filePath,
        ref: commit,
      });
      content = decodeContent(Response.parse(response).data);
    } catch (error) {
      // No se cachea: un 404 también puede ser un permiso que falta y se corrige después.
      if (statusOf(error) === 404) return null;
      throw translateGitHubError(error);
    }
    this.#cache.write(key, null, { content });
    return content;
  }

  async listBranches(ref: RepoRef): Promise<CappedList<BranchSummary>> {
    const repo = Ref.parse(ref);
    return this.#conditionalPages(
      `${repoPrefix(repo)}branches`,
      BranchPayload,
      RawBranch,
      (page, headers) =>
        this.#api.repos.listBranches({ ...params(repo), per_page: LIST_PER_PAGE, page, headers }),
    );
  }

  async getBranch(ref: RepoRef, name: string): Promise<BranchSummary | null> {
    const repo = Ref.parse(ref);
    const branch = BranchName.parse(name);
    try {
      const response = await this.#api.repos.getBranch({ ...params(repo), branch });
      return RawBranch.parse(Response.parse(response).data);
    } catch (error) {
      if (statusOf(error) === 404) return null;
      throw translateGitHubError(error);
    }
  }

  async listCommits(
    ref: RepoRef,
    options: { ref: string; since?: string },
  ): Promise<CappedList<CommitSummary>> {
    const repo = Ref.parse(ref);
    const { ref: rawSha, since } = CommitsOptions.parse(options);
    const sha = rawSha.toLowerCase();
    // La historia de un sha no cambia: se guarda entera y sin vencimiento. Solo se guarda la del
    // último sha pedido, así la caché no crece con cada commit nuevo de la rama.
    const prefix = `${repoPrefix(repo)}commits:`;
    const key = `${prefix}${sha}:${since ?? ''}`;
    const cached = this.#cache.read(key, CommitListPayload);
    if (cached) return cached.payload;

    const items: CommitSummary[] = [];
    let truncated = false;
    for (let page = 1; page <= MAX_LIST_PAGES; page += 1) {
      let batch: CommitSummary[];
      try {
        const response = await this.#api.repos.listCommits({
          ...params(repo),
          sha,
          ...(since ? { since } : {}),
          per_page: LIST_PER_PAGE,
          page,
        });
        batch = z.array(RawCommit).parse(Response.parse(response).data);
      } catch (error) {
        throw translateGitHubError(error);
      }
      items.push(...batch);
      if (batch.length < LIST_PER_PAGE) break;
      truncated = page === MAX_LIST_PAGES;
    }
    const value = { items, truncated };
    this.#cache.retain(prefix, []);
    this.#cache.write(key, null, value);
    return value;
  }

  async listPullRequests(
    ref: RepoRef,
    options: { state: 'all' },
  ): Promise<CappedList<PullRequestSummary>> {
    const repo = Ref.parse(ref);
    const { state } = PullRequestsOptions.parse(options);
    return this.#conditionalPages(
      `${repoPrefix(repo)}pulls-${state}`,
      PullRequestPayload,
      RawPullRequest,
      (page, headers) =>
        this.#api.pulls.list({
          ...params(repo),
          state,
          sort: 'created',
          direction: 'desc',
          per_page: LIST_PER_PAGE,
          page,
          headers,
        }),
    );
  }

  async listPullCommits(
    ref: RepoRef,
    number: number,
    options: { headSha: string },
  ): Promise<CappedList<CommitSummary>> {
    const repo = Ref.parse(ref);
    const pull_number = PullNumber.parse(number);
    const head = Sha.parse(options.headSha).toLowerCase();
    // Se guarda lo de la última punta de cada PR: la caché no crece con cada push.
    const prefix = `${repoPrefix(repo)}pull-commits:${pull_number}:`;
    const key = `${prefix}${head}`;
    const cached = this.#cache.read(key, CommitListPayload);
    if (cached) return cached.payload;

    const items: CommitSummary[] = [];
    for (let page = 1; page <= MAX_PULL_COMMIT_PAGES; page += 1) {
      let batch: CommitSummary[];
      try {
        const response = await this.#api.pulls.listCommits({
          ...params(repo),
          pull_number,
          per_page: LIST_PER_PAGE,
          page,
        });
        batch = z.array(RawCommit).parse(Response.parse(response).data);
      } catch (error) {
        throw translateGitHubError(error);
      }
      items.push(...batch);
      if (batch.length < LIST_PER_PAGE) break;
    }
    const value = { items, truncated: items.length >= MAX_PULL_COMMITS };
    this.#cache.retain(prefix, []);
    this.#cache.write(key, null, value);
    return value;
  }

  async getTree(ref: RepoRef, sha: string): Promise<RepoTree> {
    const repo = Ref.parse(ref);
    const commit = Sha.parse(sha).toLowerCase();
    const key = `${repoPrefix(repo)}tree:${commit}`;
    const cached = this.#cache.read(key, TreePayload);
    if (cached) return cached.payload;

    let tree: RepoTree;
    try {
      const response = await this.#api.git.getTree({
        ...params(repo),
        tree_sha: commit,
        recursive: 'true',
      });
      tree = RawTree.parse(Response.parse(response).data);
    } catch (error) {
      throw translateGitHubError(error);
    }
    // Solo se guarda el último árbol, y de los blobs, los que siguen en él: lo demás ya no se
    // vuelve a leer y la caché no crece con cada commit.
    this.#cache.retain(`${repoPrefix(repo)}tree:`, []);
    this.#cache.retain(
      `${repoPrefix(repo)}blob:`,
      tree.files.map((file) => `${repoPrefix(repo)}blob:${file.sha.toLowerCase()}`),
    );
    this.#cache.write(key, null, tree);
    return tree;
  }

  async getBlobContent(ref: RepoRef, blobSha: string): Promise<string | null> {
    const repo = Ref.parse(ref);
    const sha = Sha.parse(blobSha).toLowerCase();
    // Un blob es su contenido: el mismo sha en otro commit no se vuelve a pedir.
    const key = `${repoPrefix(repo)}blob:${sha}`;
    const cached = this.#cache.read(key, ContentPayload);
    if (cached) return cached.payload.content;

    let content: string | null;
    try {
      const response = await this.#api.git.getBlob({ ...params(repo), file_sha: sha });
      const blob = RawBlob.parse(Response.parse(response).data);
      content =
        blob.size > MAX_BLOB_BYTES || blob.encoding !== 'base64'
          ? null
          : Buffer.from(blob.content, 'base64').toString('utf8');
    } catch (error) {
      throw translateGitHubError(error);
    }
    this.#cache.write(key, null, { content });
    return content;
  }

  async compareCommits(ref: RepoRef, base: string, head: string): Promise<CommitComparison> {
    const repo = Ref.parse(ref);
    const basehead = `${Sha.parse(base).toLowerCase()}...${Sha.parse(head).toLowerCase()}`;
    const commits: CommitComparison['commits'] = [];
    const files: PullFile[] = [];
    let status: CommitComparison['status'] = 'identical';
    let aheadBy = 0;
    let more = false;
    // Los commits y los archivos se paginan juntos, de a 100.
    for (let page = 1; page <= MAX_COMPARE_PAGES; page += 1) {
      let data: z.infer<typeof RawComparison>;
      try {
        const response = await this.#api.repos.compareCommitsWithBasehead({
          ...params(repo),
          basehead,
          per_page: COMPARE_PER_PAGE,
          page,
        });
        data = RawComparison.parse(Response.parse(response).data);
      } catch (error) {
        throw translateGitHubError(error);
      }
      ({ status, ahead_by: aheadBy } = data);
      commits.push(
        ...data.commits.map(({ sha, commit }) => ({
          sha,
          title: commit.message.split('\n')[0] ?? '',
        })),
      );
      files.push(...(data.files ?? []));
      more =
        data.commits.length === COMPARE_PER_PAGE || (data.files ?? []).length === COMPARE_PER_PAGE;
      if (!more) break;
    }
    return { status, aheadBy, commits, files, truncated: more || commits.length < aheadBy };
  }

  async createCommentReview(
    ref: RepoRef,
    number: number,
    input: { commitId: string; body: string; comments: InlineComment[] },
  ): Promise<{ htmlUrl: string }> {
    const repo = Ref.parse(ref);
    const pull_number = PullNumber.parse(number);
    const { commitId, body, comments } = ReviewInput.parse(input);
    try {
      const response = await this.#api.pulls.createReview({
        ...params(repo),
        pull_number,
        commit_id: commitId,
        body,
        // Fijo a propósito (ver `RepoProvider`): nunca aprobar ni pedir cambios.
        event: 'COMMENT',
        comments,
      });
      return { htmlUrl: RawReview.parse(response).data.html_url };
    } catch (error) {
      if (statusOf(error) === 422 && comments.length > 0) {
        throw new AppError(
          'INVALID_INLINE_COMMENTS',
          'GitHub rechazó la revisión por comentarios en línea inválidos: cada uno debe apuntar a una línea del diff del PR.',
          422,
        );
      }
      throw translateGitHubError(error);
    }
  }

  /** Borra la caché de un repo o, sin argumento, toda. */
  clearCache(ref?: RepoRef): void {
    this.#cache.clear(ref ? repoPrefix(Ref.parse(ref)) : '');
  }

  /**
   * Lista paginada con `If-None-Match` en cada página, hasta `MAX_LIST_PAGES`. Si cambia una
   * página, las siguientes también se revalidan contra su propio ETag.
   */
  async #conditionalPages<T>(
    key: string,
    payload: z.ZodType<T>,
    raw: z.ZodType<T>,
    request: (page: number, headers: Record<string, string>) => Promise<unknown>,
  ): Promise<CappedList<T>> {
    const items: T[] = [];
    let truncated = false;
    for (let page = 1; page <= MAX_LIST_PAGES; page += 1) {
      const batch = await this.#conditional(
        `${key}:${page}`,
        z.array(payload),
        z.array(raw),
        (headers) => request(page, headers),
      );
      items.push(...batch);
      if (batch.length < LIST_PER_PAGE) break;
      truncated = page === MAX_LIST_PAGES;
    }
    return { items, truncated };
  }

  /** Lectura con `If-None-Match`: ante un 304 devuelve lo guardado. */
  async #conditional<T>(
    key: string,
    payload: z.ZodType<T>,
    raw: z.ZodType<T>,
    request: (headers: Record<string, string>) => Promise<unknown>,
  ): Promise<T> {
    const cached = this.#cache.read(key, payload);
    const headers: Record<string, string> = cached?.etag ? { 'if-none-match': cached.etag } : {};
    let value: T;
    let etag: string | null;
    try {
      const response = Response.parse(await request(headers));
      value = raw.parse(response.data);
      etag = response.headers?.etag ?? null;
    } catch (error) {
      if (cached?.etag && statusOf(error) === 304) return cached.payload;
      if (classifyGitHubError(error) === 'not_found') this.#cache.delete(key);
      throw translateGitHubError(error);
    }
    this.#cache.write(key, etag, value);
    return value;
  }
}
