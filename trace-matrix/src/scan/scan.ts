import type { TraceScanWarning, TraceSourceType } from '@atalaya/contracts';
import {
  AppError,
  MAX_BLOB_BYTES,
  type BranchSummary,
  type PullRequestSummary,
  type RepoProvider,
  type RepoRef,
  type TreeFile,
} from '@atalaya/core';
import { createIdMatcher } from '../extract/pattern.js';
import {
  extractFromBranch,
  extractFromCommit,
  extractFromPullRequest,
  merge,
} from '../extract/sources.js';
import { extractFromTestFile } from '../extract/tests.js';
import type { Extraction } from '../extract/types.js';
import { attributeCommits } from './attribution.js';
import { matchesAny } from './globs.js';
import { mapLimit } from './limit.js';

/** Archivos de prueba que se leen a la vez. */
const READ_CONCURRENCY = 5;
/** Archivos de prueba que se leen en un escaneo, como mucho; de los demás se avisa. */
export const MAX_TEST_FILES = 1000;
/** PRs abiertos sin ID de los que se leen los commits, como mucho; de los demás se avisa. */
export const MAX_PULLS_WITH_COMMITS = 100;
/** Extensiones que nunca tienen texto que leer, aunque estén en una carpeta `tests/`. */
const BINARY_EXTENSIONS = new Set([
  'png',
  'jpg',
  'jpeg',
  'gif',
  'webp',
  'bmp',
  'ico',
  'svgz',
  'avif',
  'tif',
  'tiff',
  'pdf',
  'zip',
  'gz',
  'tgz',
  'bz2',
  'xz',
  '7z',
  'rar',
  'jar',
  'war',
  'mp3',
  'mp4',
  'wav',
  'ogg',
  'webm',
  'mov',
  'avi',
  'woff',
  'woff2',
  'ttf',
  'otf',
  'eot',
  'exe',
  'dll',
  'so',
  'dylib',
  'bin',
  'class',
  'pyc',
  'o',
  'a',
  'wasm',
  'sqlite',
  'db',
  'xlsx',
  'docx',
  'pptx',
]);

const isBinary = (path: string) => {
  const name = path.slice(path.lastIndexOf('/') + 1);
  const dot = name.lastIndexOf('.');
  return dot > 0 && BINARY_EXTENSIONS.has(name.slice(dot + 1).toLowerCase());
};

export interface ScanInput {
  provider: RepoProvider;
  ref: RepoRef;
  idPattern: string;
  projectKey: string;
  testGlobs: readonly string[];
  /** `null` usa la rama principal. */
  baseBranch: string | null;
  ignoreBranches: readonly string[];
}

/** Dónde está una referencia: el origen y cómo abrirlo en GitHub. */
export interface Source {
  type: TraceSourceType;
  /** Nombre de rama, sha de commit, número de PR o ruta de la prueba. */
  id: string;
  url: string;
}

export interface ScanRow extends Extraction {
  source: Source;
}

/** Un PR del repositorio, nombre o no un issue. */
export interface ScannedPull {
  number: number;
  title: string;
  url: string;
  /** `closed` es cerrado sin fusionar. */
  state: 'open' | 'merged' | 'closed';
  baseRef: string;
  headRef: string;
}

/** Un commit de la rama base, nombre o no un issue. */
export interface ScannedCommit {
  sha: string;
  /** Primera línea del mensaje. */
  title: string;
  url: string;
  /** PRs fusionados que lo trajeron. */
  pulls: number[];
}

export interface ScanResult {
  /** Ver `scanConfigKey`. */
  configKey: string;
  baseBranch: string;
  headSha: string;
  testFiles: number;
  warnings: TraceScanWarning[];
  rows: ScanRow[];
  pulls: ScannedPull[];
  commits: ScannedCommit[];
}

/** Resume lo que cambia el resultado de un escaneo, para saber si uno guardado sigue sirviendo. */
export function scanConfigKey(input: Omit<ScanInput, 'provider' | 'ref'>): string {
  const { idPattern, projectKey, testGlobs, baseBranch, ignoreBranches } = input;
  return JSON.stringify([idPattern, projectKey, testGlobs, baseBranch, ignoreBranches]);
}

const pullState = (pull: PullRequestSummary): ScannedPull['state'] =>
  pull.merged ? 'merged' : pull.state;

/**
 * La URL de una referencia: en una prueba, apunta a la línea (`ruta:línea` en `location`); en el
 * resto, al origen.
 */
export function referenceUrl(source: Source, location: string): string {
  if (source.type !== 'test') return source.url;
  const line = location.slice(location.lastIndexOf(':') + 1);
  return /^[1-9]\d*$/.test(line) ? `${source.url}#L${line}` : source.url;
}

/** Cada segmento por separado: una rama puede tener `/` y caracteres especiales. */
const pathUrl = (value: string) => value.split('/').map(encodeURIComponent).join('/');

/**
 * Recorre el repositorio con `RepoProvider` (siempre con su caché) y extrae las referencias a
 * issues de ramas, commits de la rama base, PRs de cualquier estado y archivos de prueba.
 */
export async function scanRepository(input: ScanInput): Promise<ScanResult> {
  const { provider, ref } = input;
  const matcher = createIdMatcher(input.idPattern, input.projectKey);
  const warnings: TraceScanWarning[] = [];

  const { defaultBranch, htmlUrl } = await provider.getRepo(ref);
  const baseBranch = input.baseBranch ?? defaultBranch;
  const branches = await provider.listBranches(ref);
  if (branches.truncated) warnings.push('BRANCHES_TRUNCATED');
  let base: BranchSummary | null | undefined = branches.items.find(
    (branch) => branch.name === baseBranch,
  );
  // Con más de 1.000 ramas la base puede no estar en la lista: se pide sola.
  if (!base && branches.truncated) base = await provider.getBranch(ref, baseBranch);
  if (!base) {
    throw new AppError(
      'BASE_BRANCH_NOT_FOUND',
      `La rama base «${baseBranch}» no existe en ${ref.owner}/${ref.name}: revise la configuración de la herramienta.`,
      400,
    );
  }

  // Commits y árbol se piden por sha: si la rama no se movió, salen de la caché sin ir a GitHub.
  const commits = await provider.listCommits(ref, { ref: base.sha });
  if (commits.truncated) warnings.push('COMMITS_TRUNCATED');
  const pulls = await provider.listPullRequests(ref, { state: 'all' });
  if (pulls.truncated) warnings.push('PULL_REQUESTS_TRUNCATED');
  const tree = await provider.getTree(ref, base.sha);
  if (tree.truncated) warnings.push('TREE_TRUNCATED');

  // Los que GitHub no daría (más de 1 MB) o no son texto ni se piden.
  const candidates: TreeFile[] = [];
  let skipped = false;
  for (const file of tree.files) {
    if (!matchesAny(file.path, input.testGlobs)) continue;
    if (file.size > MAX_BLOB_BYTES || isBinary(file.path)) skipped = true;
    else candidates.push(file);
  }
  const testFiles = candidates.slice(0, MAX_TEST_FILES);
  // Por sha de blob: un archivo que no cambió no se vuelve a pedir aunque cambie el commit.
  const contents = await mapLimit(testFiles, READ_CONCURRENCY, (file) =>
    provider.getBlobContent(ref, file.sha),
  );
  if (skipped || contents.some((content) => content === null)) warnings.push('TEST_FILES_SKIPPED');
  if (candidates.length > MAX_TEST_FILES) warnings.push('TEST_FILES_TRUNCATED');

  const rows: ScanRow[] = [];
  const add = (source: Source, found: Extraction) => {
    if (found.refs.length > 0 || found.similar.length > 0) rows.push({ source, ...found });
  };

  for (const branch of branches.items) {
    if (matchesAny(branch.name, input.ignoreBranches)) continue;
    add(
      { type: 'branch', id: branch.name, url: `${htmlUrl}/tree/${pathUrl(branch.name)}` },
      extractFromBranch(matcher, branch.name),
    );
  }
  for (const commit of commits.items) {
    add(
      { type: 'commit', id: commit.sha, url: commit.htmlUrl },
      extractFromCommit(matcher, commit.message),
    );
  }
  // De un PR abierto que no nombra ningún issue se miran además sus commits, que no están en la
  // rama base: si alguno lo nombra, el PR no es código sin requerimiento.
  const extractions = pulls.items.map((pull) => extractFromPullRequest(matcher, pull));
  const unnamed = pulls.items.flatMap((pull, index) =>
    pullState(pull) === 'open' && extractions[index]!.refs.length === 0 ? [{ pull, index }] : [],
  );
  if (unnamed.length > MAX_PULLS_WITH_COMMITS) warnings.push('PULL_COMMITS_TRUNCATED');
  await mapLimit(
    unnamed.slice(0, MAX_PULLS_WITH_COMMITS),
    READ_CONCURRENCY,
    async ({ pull, index }) => {
      const found = await provider.listPullCommits(ref, pull.number, { headSha: pull.headSha });
      if (found.truncated && !warnings.includes('PULL_COMMITS_TRUNCATED')) {
        warnings.push('PULL_COMMITS_TRUNCATED');
      }
      const messages = found.items.map((commit) => commit.message).join('\n');
      extractions[index] = merge([extractions[index]!, matcher.scan(messages, 'commits')]);
    },
  );
  pulls.items.forEach((pull, index) => {
    add({ type: 'pull_request', id: String(pull.number), url: pull.htmlUrl }, extractions[index]!);
  });
  testFiles.forEach((file, index) => {
    const content = contents[index];
    if (content == null) return;
    add(
      {
        type: 'test',
        id: file.path,
        url: `${htmlUrl}/blob/${base.sha}/${pathUrl(file.path)}`,
      },
      extractFromTestFile(matcher, file.path, content),
    );
  });

  const attributed = attributeCommits(
    commits.items,
    pulls.items.filter((pull) => pull.merged),
  );

  return {
    configKey: scanConfigKey(input),
    baseBranch,
    headSha: base.sha,
    testFiles: contents.filter((content) => content !== null).length,
    warnings,
    rows,
    pulls: pulls.items.map((pull) => ({
      number: pull.number,
      title: pull.title,
      url: pull.htmlUrl,
      state: pullState(pull),
      baseRef: pull.baseRef,
      headRef: pull.headRef,
    })),
    commits: commits.items.map((commit) => ({
      sha: commit.sha,
      title: commit.message.split('\n')[0] ?? '',
      url: commit.htmlUrl,
      pulls: attributed.get(commit.sha) ?? [],
    })),
  };
}
