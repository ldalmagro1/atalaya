import { z } from 'zod';
import type { GitHubApi } from './client.js';
import { translateGitHubError } from './errors.js';

const Comparison = z.object({
  status: z.enum(['identical', 'ahead', 'behind', 'diverged']),
  ahead_by: z.number().int().nonnegative(),
  commits: z.array(
    z.object({
      sha: z.string(),
      commit: z.object({
        message: z.string(),
        committer: z.object({ date: z.string().optional() }).nullable(),
      }),
    }),
  ),
});

export interface BranchComparison {
  /** Cómo está la rama respecto del commit base. */
  status: 'identical' | 'ahead' | 'behind' | 'diverged';
  aheadBy: number;
  /** Los commits que la rama tiene de más, del más antiguo al más nuevo (GitHub da hasta 250). */
  commits: { sha: string; title: string; date: string | null }[];
}

/** Compara una rama con un commit: qué le falta a quien tiene `base` para estar en `branch`. */
export async function compareWithBranch(
  api: GitHubApi,
  { owner, name }: { owner: string; name: string },
  base: string,
  branch: string,
): Promise<BranchComparison> {
  let data: unknown;
  try {
    ({ data } = await api.repos.compareCommitsWithBasehead({
      owner,
      repo: name,
      basehead: `${base}...${branch}`,
    }));
  } catch (error) {
    throw translateGitHubError(error);
  }
  const parsed = Comparison.safeParse(data);
  if (!parsed.success) throw translateGitHubError(parsed.error);
  const { status, ahead_by: aheadBy, commits } = parsed.data;
  return {
    status,
    aheadBy,
    commits: commits.map(({ sha, commit }) => ({
      sha,
      title: commit.message.split('\n')[0] ?? '',
      date: commit.committer?.date ?? null,
    })),
  };
}
