import { describe, expect, it } from 'vitest';
import { PullDetailResponse, PullListResponse } from './pulls.js';

const summary = {
  number: 7,
  title: 'Cambio de ejemplo',
  author: 'persona-de-ejemplo',
  updatedAt: '2026-01-02T03:04:05Z',
  htmlUrl: 'https://github.com/acme/api/pull/7',
};

describe('respuestas de pull requests', () => {
  it('admite la lista de PRs', () => {
    expect(PullListResponse.parse({ pulls: [summary] }).pulls).toEqual([summary]);
  });

  it('admite el detalle con sus archivos y rechaza un estado desconocido', () => {
    const file = {
      filename: 'src/a.ts',
      status: 'modified',
      additions: 1,
      deletions: 0,
      patchChars: 20,
      ignored: false,
      deliverable: true,
    };
    const detail = {
      ...summary,
      body: null,
      headSha: 'a'.repeat(40),
      baseSha: 'b'.repeat(40),
      headRef: 'cambio',
      baseRef: 'main',
      files: [file],
    };
    expect(PullDetailResponse.parse(detail)).toEqual(detail);
    expect(
      PullDetailResponse.safeParse({ ...detail, files: [{ ...file, status: 'otro' }] }).success,
    ).toBe(false);
  });
});
