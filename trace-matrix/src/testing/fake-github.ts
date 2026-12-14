import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { GitHubApi } from '@atalaya/core';

export interface FakeCommit {
  sha: string;
  html_url: string;
  commit: { message: string };
  parents?: { sha: string }[];
}

/** Respuestas grabadas e inventadas de `test/fixtures/github.json`. */
export interface GitHubFixture {
  repo: { default_branch: string; html_url: string };
  branches: { name: string; commit: { sha: string } }[];
  /** Ramas que existen pero no salen en la lista (repositorios con más de 1.000). */
  hiddenBranches?: { name: string; commit: { sha: string } }[];
  commits: FakeCommit[];
  pulls: {
    number: number;
    title: string;
    body: string | null;
    head: { ref: string; sha: string };
    base?: { ref: string };
    state?: string;
    merged_at?: string | null;
    merge_commit_sha?: string | null;
  }[];
  /** Commits de cada PR, por número; sin entrada no tiene ninguno. */
  pullCommits?: Record<string, FakeCommit[]>;
  tree: {
    sha: string;
    truncated: boolean;
    tree: { path: string; type: string; sha: string; size?: number }[];
  };
  blobs: Record<string, { encoding: string; size: number; content: string }>;
}

export const FIXTURE_PATH = resolve(
  import.meta.dirname,
  '..',
  '..',
  'test',
  'fixtures',
  'github.json',
);

export function loadFixture(): GitHubFixture {
  return JSON.parse(readFileSync(FIXTURE_PATH, 'utf8')) as GitHubFixture;
}

type Method =
  | 'repos.get'
  | 'listBranches'
  | 'getBranch'
  | 'listCommits'
  | 'pulls.list'
  | 'pulls.listCommits'
  | 'getTree'
  | 'getBlob';

export interface FakeGitHub {
  api: GitHubApi;
  /** Pedidos hechos, por método; los 304 se cuentan aparte. */
  calls: Record<Method, number>;
  notModified: Record<Method, number>;
}

const notModified = () =>
  Object.assign(new Error('Not Modified'), { status: 304, response: { headers: {} } });

/**
 * Cliente de GitHub falso que responde con el fixture y revalida con ETag: si el pedido trae el
 * `if-none-match` de la última respuesta, contesta 304 (como GitHub cuando nada cambió).
 */
export function fakeGitHub(fixture: GitHubFixture = loadFixture()): FakeGitHub {
  const calls = {} as Record<Method, number>;
  const skipped = {} as Record<Method, number>;
  const count = (method: Method) => (calls[method] = (calls[method] ?? 0) + 1);
  const conditional = async (
    method: Method,
    headers: Record<string, string> | undefined,
    data: unknown,
  ) => {
    count(method);
    const etag = `"${method}"`;
    if (headers?.['if-none-match'] === etag) {
      skipped[method] = (skipped[method] ?? 0) + 1;
      throw notModified();
    }
    return { data, headers: { etag } };
  };
  const unused = async () => {
    throw new Error('no se usa en la matriz');
  };

  const api: GitHubApi = {
    users: { getAuthenticated: unused },
    repos: {
      get: (params) => conditional('repos.get', params.headers, fixture.repo) as never,
      getContent: unused,
      compareCommitsWithBasehead: unused,
      listBranches: (params) =>
        conditional(
          'listBranches',
          params.headers,
          fixture.branches.slice(
            (params.page - 1) * params.per_page,
            params.page * params.per_page,
          ),
        ),
      getBranch: async (params) => {
        count('getBranch');
        const found = [...fixture.branches, ...(fixture.hiddenBranches ?? [])].find(
          (branch) => branch.name === params.branch,
        );
        if (!found) throw Object.assign(new Error('Not Found'), { status: 404 });
        return { data: found, headers: {} };
      },
      listCommits: async (params) => {
        count('listCommits');
        return { data: params.page === 1 ? fixture.commits : [], headers: {} };
      },
    },
    git: {
      getTree: async () => {
        count('getTree');
        return { data: fixture.tree, headers: {} };
      },
      getBlob: async (params) => {
        count('getBlob');
        return { data: fixture.blobs[params.file_sha], headers: {} };
      },
    },
    pulls: {
      list: (params) =>
        conditional('pulls.list', params.headers, params.page === 1 ? fixture.pulls : []),
      get: unused,
      listFiles: unused,
      listCommits: async (params) => {
        count('pulls.listCommits');
        const commits = fixture.pullCommits?.[String(params.pull_number)] ?? [];
        return { data: params.page === 1 ? commits : [], headers: {} };
      },
      createReview: unused,
    },
  };
  return { api, calls, notModified: skipped };
}
