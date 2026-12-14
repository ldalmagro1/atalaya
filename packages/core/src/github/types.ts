export interface RepoRef {
  owner: string;
  name: string;
}

export interface PullSummary {
  number: number;
  title: string;
  author: string;
  updatedAt: string;
  htmlUrl: string;
}

export interface PullDetail extends PullSummary {
  body: string | null;
  headSha: string;
  baseSha: string;
  headRef: string;
  baseRef: string;
}

export interface PullFile {
  filename: string;
  status: 'added' | 'modified' | 'removed' | 'renamed' | 'copied' | 'changed' | 'unchanged';
  additions: number;
  deletions: number;
  patch: string | null;
}

/** Lo que cambió entre dos commits de un repositorio. */
export interface CommitComparison {
  /** Cómo está `head` respecto de `base`: `behind` y `diverged` son un rebase o un force-push. */
  status: 'identical' | 'ahead' | 'behind' | 'diverged';
  aheadBy: number;
  /** Los commits de `head` que `base` no tiene, del más antiguo al más nuevo. */
  commits: { sha: string; title: string }[];
  /** Archivos que cambian entre `base` y `head`. */
  files: PullFile[];
  /** GitHub no entrega todo: hay más commits o archivos de los que llegaron. */
  truncated: boolean;
}

/** Una lista que puede haber llegado al tope de páginas: `truncated` avisa que hay más. */
export interface CappedList<T> {
  items: T[];
  truncated: boolean;
}

export interface BranchSummary {
  name: string;
  /** Sha del último commit de la rama. */
  sha: string;
}

export interface CommitSummary {
  sha: string;
  /** Mensaje completo, no solo la primera línea. */
  message: string;
  htmlUrl: string;
  /** Shas de sus padres: con dos o más es un commit de fusión. */
  parents: string[];
}

/** PR de cualquier estado, con lo necesario para buscar referencias en él. */
export interface PullRequestSummary extends PullSummary {
  state: 'open' | 'closed';
  merged: boolean;
  body: string | null;
  headRef: string;
  headSha: string;
  baseRef: string;
  /**
   * Fusionado: el commit que dejó en la rama destino (el de fusión, el del squash o el último
   * del rebase). Sin fusionar, GitHub informa uno de prueba que no está en ninguna rama.
   */
  mergeCommitSha: string | null;
}

/** Archivo de un árbol; las carpetas y los submódulos no se incluyen. */
export interface TreeFile {
  path: string;
  /** Sha del blob: el mismo contenido tiene el mismo sha en cualquier commit. */
  sha: string;
  size: number;
}

export interface RepoTree {
  files: TreeFile[];
  /** GitHub cortó el árbol recursivo (más de 100.000 entradas o 7 MB). */
  truncated: boolean;
}

export interface InlineComment {
  path: string;
  line: number;
  side: 'RIGHT';
  start_line?: number;
  start_side?: 'RIGHT';
  body: string;
}

/**
 * Acceso de las herramientas a un repositorio. Por seguridad, la única escritura es
 * `createCommentReview`: no hay forma de aprobar, pedir cambios ni fusionar un PR.
 */
export interface RepoProvider {
  getRepo(ref: RepoRef): Promise<{ defaultBranch: string; htmlUrl: string }>;
  /** `README.md` de la raíz en la rama por defecto; `null` si no hay uno legible. */
  getReadme(ref: RepoRef): Promise<string | null>;
  /** Hasta 50 PRs abiertos, del actualizado más recientemente al más antiguo. */
  listOpenPulls(ref: RepoRef): Promise<PullSummary[]>;
  getPull(ref: RepoRef, number: number): Promise<PullDetail>;
  /** Hasta 300 archivos (páginas de 100). */
  listPullFiles(ref: RepoRef, number: number): Promise<PullFile[]>;
  /** Contenido de un archivo en un commit; `null` si no hay un archivo legible en esa ruta. */
  getFileContent(ref: RepoRef, path: string, sha: string): Promise<string | null>;
  /** Ramas del repositorio, en páginas de 100 y hasta 1.000. */
  listBranches(ref: RepoRef): Promise<CappedList<BranchSummary>>;
  /** Una rama por nombre, sin caché; `null` si no existe. */
  getBranch(ref: RepoRef, name: string): Promise<BranchSummary | null>;
  /**
   * Commits alcanzables desde un sha completo (inmutable, así que se cachea sin vencimiento),
   * del más nuevo al más antiguo, en páginas de 100 y hasta 1.000.
   */
  listCommits(
    ref: RepoRef,
    options: { ref: string; since?: string },
  ): Promise<CappedList<CommitSummary>>;
  /** PRs de cualquier estado, del creado más recientemente al más antiguo, hasta 1.000. */
  listPullRequests(
    ref: RepoRef,
    options: { state: 'all' },
  ): Promise<CappedList<PullRequestSummary>>;
  /**
   * Los commits de un PR (GitHub entrega hasta 250), cacheados por el sha de su punta: si el PR
   * no cambió, no se vuelven a pedir.
   */
  listPullCommits(
    ref: RepoRef,
    number: number,
    options: { headSha: string },
  ): Promise<CappedList<CommitSummary>>;
  /** Árbol recursivo de un commit (sha completo): solo los archivos. */
  getTree(ref: RepoRef, sha: string): Promise<RepoTree>;
  /** Contenido de un blob por su sha; `null` si supera 1 MB. */
  getBlobContent(ref: RepoRef, blobSha: string): Promise<string | null>;
  /** Qué cambió entre dos commits (shas completos): hasta 300 archivos y 300 commits. */
  compareCommits(ref: RepoRef, base: string, head: string): Promise<CommitComparison>;
  createCommentReview(
    ref: RepoRef,
    number: number,
    input: { commitId: string; body: string; comments: InlineComment[] },
  ): Promise<{ htmlUrl: string }>;
}
