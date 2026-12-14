import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PullInputSizeResponse, defaultRepoConfig, type Repo } from '@atalaya/contracts';
import type { Db, PullDetail, PullFile, RepoProvider } from '@atalaya/core';
import { buildApp } from '../app.js';
import { documentChars } from '../mcp/parts.js';
import { buildReviewInput } from '../reviews/review-input.js';
import { ReviewStore } from '../reviews/store.js';
import { testDb } from '../test-db.js';

const TOKEN = 'token-de-prueba-super-secreto-1234567890';
const URL_SIZE = '/repos/acme/api/pulls/7/input-size';

const PULL: PullDetail = {
  number: 7,
  title: 'Cambio de ejemplo',
  author: 'persona-de-ejemplo',
  updatedAt: '2026-01-02T03:04:05Z',
  htmlUrl: 'https://github.com/acme/api/pull/7',
  body: 'Descripción de ejemplo.',
  headSha: 'a'.repeat(40),
  baseSha: 'b'.repeat(40),
  headRef: 'cambio',
  baseRef: 'main',
};

const file = (filename: string): PullFile => ({
  filename,
  status: 'modified',
  additions: 1,
  deletions: 1,
  patch: '@@ -1 +1 @@\n-viejo\n+nuevo',
});

const FILES = [file('src/a.ts'), file('src/b.ts'), file('NOTAS.md'), file('package-lock.json')];

const REPO: Repo = {
  id: 1,
  owner: 'acme',
  name: 'api',
  config: { ...defaultRepoConfig(), context: 'Contexto de ejemplo.' },
  createdAt: '2026-01-01 00:00:00',
  updatedAt: '2026-01-01 00:00:00',
};

describe('medición del pedido de revisión', () => {
  let app: FastifyInstance;
  let db: Db;
  const getFileContent = vi.fn<RepoProvider['getFileContent']>(async (_ref, path) =>
    `contenido de ${path}\n`.repeat(3),
  );
  const unused = () => Promise.reject(new Error('no se usa'));
  const provider: RepoProvider = {
    getRepo: unused,
    getReadme: unused,
    listOpenPulls: unused,
    getPull: async () => PULL,
    listPullFiles: async () => FILES,
    getFileContent,
    compareCommits: unused,
    createCommentReview: unused,
    listBranches: unused,
    getBranch: unused,
    listCommits: unused,
    listPullRequests: unused,
    getTree: unused,
    getBlobContent: unused,
    listPullCommits: unused,
  };

  beforeEach(() => {
    db = testDb();
    getFileContent.mockClear();
    app = buildApp({
      internalToken: TOKEN,
      logger: { level: 'silent' },
      gateway: { getRepo: async () => REPO },
      repoProvider: provider,
      db,
      maxFileChars: 30_000,
      warnInputChars: 5_000,
      webBaseUrl: 'https://atalaya.ejemplo.test',
    });
  });
  afterEach(async () => {
    await app.close();
    db.close();
  });

  const measure = async (payload: object) =>
    app.inject({
      method: 'POST',
      url: URL_SIZE,
      headers: { 'x-atalaya-internal-token': TOKEN },
      payload,
    });

  const sizeOf = async (payload: object = {}) => {
    const res = await measure(payload);
    expect(res.statusCode, res.body).toBe(200);
    return PullInputSizeResponse.parse(res.json());
  };

  it('sin lista mide los no ignorados y no devuelve contenido del PR', async () => {
    const res = await measure({});
    const size = PullInputSizeResponse.parse(res.json());
    expect(size.files.map((entry) => entry.filename)).toEqual(['src/a.ts', 'src/b.ts']);
    expect(size).toMatchObject({ headSha: PULL.headSha, warnChars: 5_000 });
    expect(res.body).not.toContain('contenido de');
  });

  it('mide solo lo pedido, aunque esté ignorado, incluido el Markdown', async () => {
    const size = await sizeOf({ files: ['package-lock.json', 'NOTAS.md', 'no-existe.ts'] });
    expect(size.files.map((entry) => entry.filename)).toEqual(['NOTAS.md', 'package-lock.json']);
    expect(getFileContent.mock.calls.map(([, path]) => path)).toEqual([
      'NOTAS.md',
      'package-lock.json',
    ]);
    expect(size.files.every((entry) => entry.chars > 0)).toBe(true);
  });

  it('la suma coincide con el texto que recibiría Claude', async () => {
    const size = await sizeOf();
    const included = FILES.slice(0, 2);
    const blocks = await buildReviewInput({
      repo: REPO,
      provider,
      ref: { owner: 'acme', name: 'api' },
      store: new ReviewStore(db),
      pull: PULL,
      files: FILES,
      included,
      focusNote: null,
      maxFileChars: 30_000,
    });
    const total = size.files.reduce((sum, entry) => sum + entry.chars, size.baseChars);
    expect(total).toBe(documentChars(blocks));
  });

  it.each([{ files: 'src/a.ts' }, { files: [''] }, { otra: true }])(
    'rechaza una entrada inválida %j',
    async (payload) => {
      expect((await measure(payload)).statusCode).toBe(400);
    },
  );
});
