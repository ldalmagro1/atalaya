import type { TraceScanWarning, TraceSourceType } from '@atalaya/contracts';
import { AppError, type RepoProvider, type RepoRef } from '@atalaya/core';
import { createIdMatcher } from '../extract/pattern.js';
import {
  extractFromBranch,
  extractFromCommit,
  extractFromPullRequest,
} from '../extract/sources.js';
import { extractFromTestFile } from '../extract/tests.js';
import type { Extraction } from '../extract/types.js';
import { matchesAny } from './globs.js';
import { mapLimit } from './limit.js';

/** Archivos de prueba que se leen a la vez. */
const READ_CONCURRENCY = 5;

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

export interface ScanResult {
  baseBranch: string;
  headSha: string;
  testFiles: number;
  warnings: TraceScanWarning[];
  rows: ScanRow[];
}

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
  const base = branches.items.find((branch) => branch.name === baseBranch);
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

  const testFiles = tree.files.filter((file) => matchesAny(file.path, input.testGlobs));
  // Por sha de blob: un archivo que no cambió no se vuelve a pedir aunque cambie el commit.
  const contents = await mapLimit(testFiles, READ_CONCURRENCY, (file) =>
    provider.getBlobContent(ref, file.sha),
  );
  if (contents.some((content) => content === null)) warnings.push('TEST_FILES_SKIPPED');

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
  for (const pull of pulls.items) {
    add(
      { type: 'pull_request', id: String(pull.number), url: pull.htmlUrl },
      extractFromPullRequest(matcher, pull),
    );
  }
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

  return {
    baseBranch,
    headSha: base.sha,
    testFiles: contents.filter((content) => content !== null).length,
    warnings,
    rows,
  };
}
