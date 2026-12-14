import type { GitHubApi } from '@atalaya/core';

type Overrides = { [K in keyof GitHubApi]?: Partial<GitHubApi[K]> };

/** Cliente de GitHub falso (sin red) en el que todo repositorio existe. Datos inventados. */
export function fakeGitHub(overrides: Overrides = {}): GitHubApi {
  return {
    users: {
      getAuthenticated: async () => ({ data: { login: 'lucas' } }),
      ...overrides.users,
    },
    repos: {
      get: async ({ owner, repo }) => ({
        data: { default_branch: 'develop', html_url: `https://github.com/${owner}/${repo}` },
      }),
      getContent: async () => ({ data: [] }),
      compareCommitsWithBasehead: async () => ({
        data: { status: 'identical', ahead_by: 0, commits: [] },
      }),
      listBranches: async () => ({ data: [] }),
      getBranch: async () => ({ data: { name: 'main', commit: { sha: 'a'.repeat(40) } } }),
      listCommits: async () => ({ data: [] }),
      ...overrides.repos,
    },
    git: {
      getTree: async () => ({ data: { tree: [], truncated: false } }),
      getBlob: async () => ({ data: { encoding: 'base64', content: '', size: 0 } }),
      ...overrides.git,
    },
    pulls: {
      list: async () => ({ data: [] }),
      get: async () => ({ data: {} }),
      listFiles: async () => ({ data: [] }),
      listCommits: async () => ({ data: [] }),
      createReview: async () => ({ data: {} }),
      ...overrides.pulls,
    },
  };
}
