import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  PullDetailResponse,
  PullListResponse,
  defaultRepoConfig,
  type Repo,
  type RepoConfig,
} from '@atalaya/contracts';
import { AppError, type PullDetail, type PullFile, type RepoProvider } from '@atalaya/core';
import { buildApp } from '../app.js';
import { createGatewayClient, type FetchFn } from '../gateway-client.js';
import { testDb } from '../test-db.js';

const TOKEN = 'token-de-prueba-super-secreto-1234567890';
const GATEWAY = 'http://127.0.0.1:3001';
const SHA = 'a'.repeat(40);

const PULL: PullDetail = {
  number: 7,
  title: 'Cambio de ejemplo',
  author: 'persona-de-ejemplo',
  updatedAt: '2026-01-02T03:04:05Z',
  htmlUrl: 'https://github.com/acme/api/pull/7',
  body: null,
  headSha: SHA,
  baseSha: 'b'.repeat(40),
  headRef: 'cambio',
  baseRef: 'main',
};

const FILES: PullFile[] = [
  {
    filename: 'src/a.ts',
    status: 'modified',
    additions: 1,
    deletions: 1,
    patch: '@@ -1 +1 @@\n-a\n+b',
  },
  { filename: 'logo.png', status: 'added', additions: 0, deletions: 0, patch: null },
];

const repo = (config: RepoConfig): Repo => ({
  id: 1,
  owner: 'acme',
  name: 'api',
  config,
  createdAt: '2026-01-01 00:00:00',
  updatedAt: '2026-01-01 00:00:00',
});

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const registered =
  (config: RepoConfig = defaultRepoConfig()): FetchFn =>
  async () =>
    json(200, repo(config));

function fakeProvider(overrides: Partial<RepoProvider> = {}) {
  const unused = () => Promise.reject(new Error('no se usa en estos tests'));
  return {
    getRepo: vi.fn<RepoProvider['getRepo']>(unused),
    getReadme: vi.fn<RepoProvider['getReadme']>(unused),
    listOpenPulls: vi.fn<RepoProvider['listOpenPulls']>(async () => [
      {
        number: PULL.number,
        title: PULL.title,
        author: PULL.author,
        updatedAt: PULL.updatedAt,
        htmlUrl: PULL.htmlUrl,
      },
    ]),
    getPull: vi.fn<RepoProvider['getPull']>(async () => PULL),
    listPullFiles: vi.fn<RepoProvider['listPullFiles']>(async () => FILES),
    getFileContent: vi.fn<RepoProvider['getFileContent']>(unused),
    compareCommits: vi.fn<RepoProvider['compareCommits']>(unused),
    createCommentReview: vi.fn<RepoProvider['createCommentReview']>(unused),
    listBranches: vi.fn<RepoProvider['listBranches']>(unused),
    getBranch: vi.fn<RepoProvider['getBranch']>(unused),
    listCommits: vi.fn<RepoProvider['listCommits']>(unused),
    listPullRequests: vi.fn<RepoProvider['listPullRequests']>(unused),
    getTree: vi.fn<RepoProvider['getTree']>(unused),
    getBlobContent: vi.fn<RepoProvider['getBlobContent']>(unused),
    listPullCommits: vi.fn<RepoProvider['listPullCommits']>(unused),
    ...overrides,
  };
}

describe('rutas de pull requests', () => {
  let app: FastifyInstance;
  afterEach(async () => {
    await app.close();
  });

  const start = (options: { fetchFn?: FetchFn; provider?: RepoProvider | null } = {}) => {
    const fetchFn = vi.fn<FetchFn>(options.fetchFn ?? registered());
    const provider = options.provider === undefined ? fakeProvider() : options.provider;
    app = buildApp({
      internalToken: TOKEN,
      logger: { level: 'silent' },
      gateway: createGatewayClient({ baseUrl: GATEWAY, internalToken: TOKEN, fetchFn }),
      repoProvider: provider,
      db: testDb(),
      maxFileChars: 30_000,
      warnInputChars: 300_000,
      webBaseUrl: 'http://127.0.0.1:5173',
    });
    return { fetchFn, provider };
  };

  const get = (
    url: string,
    headers: Record<string, string> = {
      'x-atalaya-internal-token': TOKEN,
    },
  ) => app.inject({ method: 'GET', url, headers });

  it('lista los PRs abiertos tras consultar el repo en el gateway', async () => {
    const { fetchFn } = start();
    const res = await get('/repos/acme/api/pulls');
    expect(res.statusCode).toBe(200);
    expect(PullListResponse.parse(res.json()).pulls.map((p) => p.number)).toEqual([7]);
    expect(fetchFn).toHaveBeenCalledWith(
      `${GATEWAY}/internal/repos/acme/api`,
      expect.objectContaining({
        headers: { 'x-atalaya-internal-token': TOKEN },
        redirect: 'error',
      }),
    );
  });

  it('devuelve el detalle del PR con cada archivo y su marca de ignorado', async () => {
    start();
    const res = await get('/repos/acme/api/pulls/7');
    expect(res.statusCode).toBe(200);
    expect(PullDetailResponse.parse(res.json())).toEqual({
      ...PULL,
      files: [
        {
          filename: 'src/a.ts',
          status: 'modified',
          additions: 1,
          deletions: 1,
          patchChars: 17,
          ignored: false,
        },
        {
          filename: 'logo.png',
          status: 'added',
          additions: 0,
          deletions: 0,
          patchChars: 0,
          ignored: true,
        },
      ],
    });
    // El diff no sale en esta respuesta.
    expect(res.body).not.toContain('@@');
  });

  it.each(['/repos/acme/api/pulls', '/repos/acme/api/pulls/7'])(
    'responde 404 REPO_NOT_REGISTERED sin tocar GitHub (%s)',
    async (url) => {
      const provider = fakeProvider();
      start({
        provider,
        fetchFn: async () => json(404, { code: 'REPO_NOT_REGISTERED', message: 'No está.' }),
      });
      const res = await get(url);
      expect(res.statusCode).toBe(404);
      expect(res.json()).toMatchObject({ code: 'REPO_NOT_REGISTERED' });
      expect(provider.listOpenPulls).not.toHaveBeenCalled();
      expect(provider.getPull).not.toHaveBeenCalled();
    },
  );

  it.each(['/repos/acme/api/pulls', '/repos/acme/api/pulls/7'])(
    'responde 403 TOOL_DISABLED sin tocar GitHub (%s)',
    async (url) => {
      const provider = fakeProvider();
      const config = {
        ...defaultRepoConfig(),
        tools: { pr_reviewer: { enabled: false, settings: {} } },
      };
      start({ provider, fetchFn: registered(config) });
      const res = await get(url);
      expect(res.statusCode).toBe(403);
      expect(res.json()).toMatchObject({ code: 'TOOL_DISABLED' });
      expect(provider.listOpenPulls).not.toHaveBeenCalled();
      expect(provider.listPullFiles).not.toHaveBeenCalled();
    },
  );

  it('atiende un repo con la sección habilitada', async () => {
    const config = {
      ...defaultRepoConfig(),
      tools: { pr_reviewer: { enabled: true, settings: {} } },
    };
    start({ fetchFn: registered(config) });
    expect((await get('/repos/acme/api/pulls')).statusCode).toBe(200);
  });

  it.each<[string, FetchFn]>([
    ['no responde', () => Promise.reject(new TypeError('fetch failed'))],
    ['no devuelve JSON', async () => new Response('<html>', { status: 200 })],
    ['devuelve otra forma', async () => json(200, { id: 1 })],
    ['rechaza el token', async () => json(401, { code: 'INVALID_INTERNAL_TOKEN', message: 'x' })],
    ['da un 404 de otra cosa', async () => json(404, { code: 'NOT_FOUND', message: 'x' })],
  ])('responde 502 GATEWAY_UNAVAILABLE si el gateway %s', async (_, fetchFn) => {
    start({ fetchFn });
    const res = await get('/repos/acme/api/pulls');
    expect(res.statusCode).toBe(502);
    expect(res.json()).toMatchObject({ code: 'GATEWAY_UNAVAILABLE' });
    expect(res.body).not.toContain(TOKEN);
  });

  it('responde 503 GITHUB_NOT_CONFIGURED sin GITHUB_TOKEN', async () => {
    start({ provider: null });
    const res = await get('/repos/acme/api/pulls');
    expect(res.statusCode).toBe(503);
    expect(res.json()).toMatchObject({ code: 'GITHUB_NOT_CONFIGURED' });
  });

  it('devuelve el error de GitHub con su código', async () => {
    start({
      provider: fakeProvider({
        getPull: async () => {
          throw new AppError('REPO_NOT_FOUND_OR_NO_ACCESS', 'No existe.', 404);
        },
      }),
    });
    const res = await get('/repos/acme/api/pulls/999');
    expect(res.statusCode).toBe(404);
    expect(res.json()).toMatchObject({ code: 'REPO_NOT_FOUND_OR_NO_ACCESS' });
  });

  it.each([
    '/repos/-acme/api/pulls',
    '/repos/acme/a%20b/pulls',
    '/repos/acme/api/pulls/0',
    '/repos/acme/api/pulls/abc',
  ])('responde 400 a una entrada inválida sin consultar a nadie (%s)', async (url) => {
    const { fetchFn } = start();
    const res = await get(url);
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ code: 'VALIDATION_ERROR' });
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('exige el token interno', async () => {
    const { fetchFn } = start();
    expect((await get('/repos/acme/api/pulls', {})).statusCode).toBe(401);
    expect(fetchFn).not.toHaveBeenCalled();
  });
});
