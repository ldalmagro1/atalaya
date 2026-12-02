import { describe, expect, it, vi } from 'vitest';
import type { GitHubApi } from './client.js';
import { compareWithBranch } from './compare.js';
import { fakeApi } from './fake-api.js';

const BASE = 'a'.repeat(40);
const HEAD = 'b'.repeat(40);
const repo = { owner: 'acme', name: 'api' };

type Compare = GitHubApi['repos']['compareCommitsWithBasehead'];

const answering = (data: unknown) => vi.fn<Compare>().mockResolvedValue({ data });
const compare = (compareCommitsWithBasehead: Compare) =>
  compareWithBranch(fakeApi({ repos: { compareCommitsWithBasehead } }), repo, BASE, 'main');

describe('compareWithBranch', () => {
  it('devuelve los commits que faltan, con la primera línea del mensaje', async () => {
    const request = answering({
      status: 'ahead',
      ahead_by: 2,
      commits: [
        {
          sha: HEAD,
          commit: { message: 'Cambio\n\ncuerpo', committer: { date: '2026-03-15T12:00:00Z' } },
        },
        { sha: BASE, commit: { message: 'Sin fecha', committer: null } },
      ],
    });
    expect(await compare(request)).toEqual({
      status: 'ahead',
      aheadBy: 2,
      commits: [
        { sha: HEAD, title: 'Cambio', date: '2026-03-15T12:00:00Z' },
        { sha: BASE, title: 'Sin fecha', date: null },
      ],
    });
    expect(request).toHaveBeenCalledWith({
      owner: 'acme',
      repo: 'api',
      basehead: `${BASE}...main`,
    });
  });

  it('traduce los errores de GitHub', async () => {
    const request = vi
      .fn<Compare>()
      .mockRejectedValue(Object.assign(new Error('x'), { status: 404 }));
    await expect(compare(request)).rejects.toMatchObject({ code: 'REPO_NOT_FOUND_OR_NO_ACCESS' });
  });

  it('rechaza una respuesta con otra forma', async () => {
    await expect(compare(answering({ raro: true }))).rejects.toMatchObject({
      code: 'GITHUB_UNAVAILABLE',
    });
  });
});
