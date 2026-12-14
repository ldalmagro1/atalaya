import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { runCoreMigrations } from '../db/core-migrations.js';
import { openDatabase, type Db } from '../db/open.js';
import { fakeApi } from './fake-api.js';
import { GitHubRepoProvider } from './repo-provider.js';

// Lecturas que suma ATAL-63 para la matriz de trazabilidad. Datos inventados.

const REF = { owner: 'acme', name: 'api' };
const SHA = 'a'.repeat(40);
const BLOB = 'c'.repeat(40);

const httpError = (status: number) =>
  Object.assign(new Error('detalle de GitHub'), { status, response: { headers: {} } });
const ok = (data: unknown, etag?: string) => ({ data, headers: etag ? { etag } : {} });
const base64 = (text: string) => Buffer.from(text, 'utf8').toString('base64');

const rawBranches = (count: number, from = 0) =>
  Array.from({ length: count }, (_, i) => ({
    name: `rama-${from + i}`,
    commit: { sha: SHA },
    protected: false,
  }));
const rawCommits = (count: number, from = 0) =>
  Array.from({ length: count }, (_, i) => ({
    sha: (from + i).toString(16).padStart(40, '0'),
    html_url: `https://github.com/acme/api/commit/${from + i}`,
    commit: { message: `DEMO-${from + i}: cambio\n\ndetalle` },
  }));
const rawPullRequest = (number: number, extra: Record<string, unknown> = {}) => ({
  number,
  title: `DEMO-${number} · cambio`,
  user: { login: 'ana' },
  updated_at: '2026-01-02T03:04:05Z',
  html_url: `https://github.com/acme/api/pull/${number}`,
  state: 'closed',
  merged_at: '2026-01-03T00:00:00Z',
  body: null,
  head: { ref: `demo-${number}-algo`, sha: number.toString(16).padStart(40, 'b') },
  base: { ref: 'main' },
  ...extra,
});

let db: Db;
beforeEach(() => {
  db = openDatabase({ path: ':memory:' });
  runCoreMigrations(db);
});
afterEach(() => db.close());

describe('listBranches', () => {
  it('devuelve nombre y sha, pagina de a 100 y revalida cada página con su ETag', async () => {
    const listBranches = vi
      .fn()
      .mockResolvedValueOnce(ok(rawBranches(100), '"p1"'))
      .mockResolvedValueOnce(ok(rawBranches(3, 100), '"p2"'))
      .mockRejectedValue(httpError(304));
    const provider = new GitHubRepoProvider(fakeApi({ repos: { listBranches } }), db);
    const first = await provider.listBranches(REF);
    expect(first.items).toHaveLength(103);
    expect(first.items[0]).toEqual({ name: 'rama-0', sha: SHA });
    expect(first.truncated).toBe(false);
    expect(listBranches).toHaveBeenNthCalledWith(2, {
      owner: 'acme',
      repo: 'api',
      per_page: 100,
      page: 2,
      headers: {},
    });

    await expect(provider.listBranches(REF)).resolves.toEqual(first);
    expect(listBranches.mock.calls.slice(2).map(([params]) => params.headers)).toEqual([
      { 'if-none-match': '"p1"' },
      { 'if-none-match': '"p2"' },
    ]);
  });

  it('se detiene en la página 10 y avisa que hay más', async () => {
    const listBranches = vi.fn().mockResolvedValue(ok(rawBranches(100)));
    const result = await new GitHubRepoProvider(
      fakeApi({ repos: { listBranches } }),
      db,
    ).listBranches(REF);
    expect(listBranches).toHaveBeenCalledTimes(10);
    expect(result).toMatchObject({ truncated: true });
    expect(result.items).toHaveLength(1000);
  });

  it('traduce los errores de GitHub', async () => {
    const listBranches = vi.fn().mockRejectedValue(httpError(404));
    await expect(
      new GitHubRepoProvider(fakeApi({ repos: { listBranches } }), db).listBranches(REF),
    ).rejects.toMatchObject({ code: 'REPO_NOT_FOUND_OR_NO_ACCESS' });
  });
});

describe('listCommits', () => {
  it('lee el mensaje completo y guarda la historia del sha sin volver a pedirla', async () => {
    const listCommits = vi
      .fn()
      .mockResolvedValueOnce(ok(rawCommits(100)))
      .mockResolvedValueOnce(ok(rawCommits(2, 100)));
    const provider = new GitHubRepoProvider(fakeApi({ repos: { listCommits } }), db);
    const first = await provider.listCommits(REF, { ref: SHA.toUpperCase() });
    expect(first.items).toHaveLength(102);
    expect(first.items[1]).toEqual({
      sha: '1'.padStart(40, '0'),
      message: 'DEMO-1: cambio\n\ndetalle',
      htmlUrl: 'https://github.com/acme/api/commit/1',
      parents: [],
    });
    expect(listCommits).toHaveBeenCalledWith({
      owner: 'acme',
      repo: 'api',
      sha: SHA,
      per_page: 100,
      page: 1,
    });
    await expect(provider.listCommits(REF, { ref: SHA })).resolves.toEqual(first);
    expect(listCommits).toHaveBeenCalledTimes(2);
  });

  it('pasa since y lo usa en la clave de la caché', async () => {
    const listCommits = vi.fn().mockResolvedValue(ok([]));
    const provider = new GitHubRepoProvider(fakeApi({ repos: { listCommits } }), db);
    await provider.listCommits(REF, { ref: SHA, since: '2026-01-01T00:00:00Z' });
    await provider.listCommits(REF, { ref: SHA });
    expect(listCommits.mock.calls.map(([params]) => params.since)).toEqual([
      '2026-01-01T00:00:00Z',
      undefined,
    ]);
  });

  it('exige un sha completo: una rama cambia y no se puede guardar sin vencimiento', async () => {
    const provider = new GitHubRepoProvider(fakeApi(), db);
    await expect(provider.listCommits(REF, { ref: 'main' })).rejects.toThrow(/sha completo/);
  });

  it('avisa si la historia supera los 1.000 commits', async () => {
    const listCommits = vi.fn().mockResolvedValue(ok(rawCommits(100)));
    const result = await new GitHubRepoProvider(
      fakeApi({ repos: { listCommits } }),
      db,
    ).listCommits(REF, { ref: SHA });
    expect(result.truncated).toBe(true);
    expect(listCommits).toHaveBeenCalledTimes(10);
  });

  it('traduce los errores y no guarda nada', async () => {
    const listCommits = vi.fn().mockRejectedValue(httpError(500));
    const provider = new GitHubRepoProvider(fakeApi({ repos: { listCommits } }), db);
    await expect(provider.listCommits(REF, { ref: SHA })).rejects.toMatchObject({
      code: 'GITHUB_UNAVAILABLE',
    });
    expect(db.prepare('SELECT count(*) AS n FROM core_gh_cache').get()).toEqual({ n: 0 });
  });
});

describe('listPullRequests', () => {
  it('pide todos los estados por creación descendente y convierte cada PR', async () => {
    const list = vi
      .fn()
      .mockResolvedValue(
        ok([
          rawPullRequest(2, { state: 'open', merged_at: null, body: 'Cierra DEMO-2' }),
          rawPullRequest(1, { user: null }),
        ]),
      );
    const result = await new GitHubRepoProvider(fakeApi({ pulls: { list } }), db).listPullRequests(
      REF,
      { state: 'all' },
    );
    expect(result).toEqual({
      truncated: false,
      items: [
        expect.objectContaining({
          number: 2,
          state: 'open',
          merged: false,
          body: 'Cierra DEMO-2',
          headRef: 'demo-2-algo',
          headSha: '2'.padStart(40, 'b'),
          mergeCommitSha: null,
          baseRef: 'main',
        }),
        expect.objectContaining({ number: 1, author: 'ghost', merged: true, body: null }),
      ],
    });
    expect(list).toHaveBeenCalledWith({
      owner: 'acme',
      repo: 'api',
      state: 'all',
      sort: 'created',
      direction: 'desc',
      per_page: 100,
      page: 1,
      headers: {},
    });
  });

  it('usa una clave distinta de la lista de abiertos', async () => {
    const provider = new GitHubRepoProvider(fakeApi(), db);
    await provider.listOpenPulls(REF);
    await provider.listPullRequests(REF, { state: 'all' });
    const keys = db
      .prepare<[], { key: string }>('SELECT key FROM core_gh_cache ORDER BY key')
      .all()
      .map((row) => row.key);
    expect(keys).toEqual(['acme/api:pulls', 'acme/api:pulls-all:1']);
  });
});

describe('listPullCommits', () => {
  const HEAD = 'c'.repeat(40);

  it('lee los commits con sus padres y no los vuelve a pedir con la misma punta', async () => {
    const listCommits = vi
      .fn()
      .mockResolvedValue(ok([{ ...rawCommits(1)[0]!, parents: [{ sha: 'd'.repeat(40) }] }]));
    const provider = new GitHubRepoProvider(fakeApi({ pulls: { listCommits } }), db);
    const first = await provider.listPullCommits(REF, 7, { headSha: HEAD });
    expect(first).toMatchObject({ truncated: false, items: [{ parents: ['d'.repeat(40)] }] });
    await expect(provider.listPullCommits(REF, 7, { headSha: HEAD })).resolves.toEqual(first);
    expect(listCommits).toHaveBeenCalledTimes(1);
    expect(listCommits).toHaveBeenCalledWith({
      owner: 'acme',
      repo: 'api',
      pull_number: 7,
      per_page: 100,
      page: 1,
    });
  });

  it('con otra punta vuelve a pedirlos y olvida los anteriores', async () => {
    const listCommits = vi.fn().mockResolvedValue(ok(rawCommits(1)));
    const provider = new GitHubRepoProvider(fakeApi({ pulls: { listCommits } }), db);
    await provider.listPullCommits(REF, 7, { headSha: HEAD });
    await provider.listPullCommits(REF, 7, { headSha: 'e'.repeat(40) });
    expect(listCommits).toHaveBeenCalledTimes(2);
    const keys = db.prepare<[], { key: string }>('SELECT key FROM core_gh_cache').all();
    expect(keys).toEqual([{ key: `acme/api:pull-commits:7:${'e'.repeat(40)}` }]);
  });

  it('avisa al llegar a los 250 que entrega GitHub', async () => {
    const listCommits = vi
      .fn()
      .mockResolvedValueOnce(ok(rawCommits(100)))
      .mockResolvedValueOnce(ok(rawCommits(100, 100)))
      .mockResolvedValueOnce(ok(rawCommits(50, 200)));
    const provider = new GitHubRepoProvider(fakeApi({ pulls: { listCommits } }), db);
    const commits = await provider.listPullCommits(REF, 7, { headSha: HEAD });
    expect(commits.items).toHaveLength(250);
    expect(commits.truncated).toBe(true);
  });

  it('un error de GitHub se traduce', async () => {
    const listCommits = vi.fn().mockRejectedValue(httpError(500));
    const provider = new GitHubRepoProvider(fakeApi({ pulls: { listCommits } }), db);
    await expect(provider.listPullCommits(REF, 7, { headSha: HEAD })).rejects.toMatchObject({
      code: 'GITHUB_UNAVAILABLE',
    });
  });
});

describe('getTree', () => {
  it('devuelve solo los archivos y guarda el árbol del sha', async () => {
    const getTree = vi.fn().mockResolvedValue(
      ok({
        sha: SHA,
        truncated: false,
        tree: [
          { path: 'src', type: 'tree', sha: 'd'.repeat(40) },
          { path: 'src/a.test.ts', type: 'blob', sha: BLOB, size: 12 },
          { path: 'vendor/lib', type: 'commit', sha: 'e'.repeat(40) },
        ],
      }),
    );
    const provider = new GitHubRepoProvider(fakeApi({ git: { getTree } }), db);
    const tree = await provider.getTree(REF, SHA);
    expect(tree).toEqual({
      truncated: false,
      files: [{ path: 'src/a.test.ts', sha: BLOB, size: 12 }],
    });
    expect(getTree).toHaveBeenCalledWith({
      owner: 'acme',
      repo: 'api',
      tree_sha: SHA,
      recursive: 'true',
    });
    await provider.getTree(REF, SHA);
    expect(getTree).toHaveBeenCalledTimes(1);
  });

  it('informa un árbol cortado por GitHub', async () => {
    const getTree = vi.fn().mockResolvedValue(ok({ sha: SHA, truncated: true, tree: [] }));
    await expect(
      new GitHubRepoProvider(fakeApi({ git: { getTree } }), db).getTree(REF, SHA),
    ).resolves.toEqual({ files: [], truncated: true });
  });

  it('exige un sha completo', async () => {
    await expect(new GitHubRepoProvider(fakeApi(), db).getTree(REF, 'main')).rejects.toThrow(
      /sha completo/,
    );
  });
});

describe('getBlobContent', () => {
  it('decodifica el contenido y no vuelve a pedir el mismo blob', async () => {
    const getBlob = vi
      .fn()
      .mockResolvedValue(
        ok({ encoding: 'base64', content: base64('// @issue DEMO-1\n'), size: 17 }),
      );
    const provider = new GitHubRepoProvider(fakeApi({ git: { getBlob } }), db);
    await expect(provider.getBlobContent(REF, BLOB)).resolves.toBe('// @issue DEMO-1\n');
    await expect(provider.getBlobContent(REF, BLOB.toUpperCase())).resolves.toBe(
      '// @issue DEMO-1\n',
    );
    expect(getBlob).toHaveBeenCalledTimes(1);
    expect(getBlob).toHaveBeenCalledWith({ owner: 'acme', repo: 'api', file_sha: BLOB });
  });

  it('devuelve null con más de 1 MB y lo guarda', async () => {
    const getBlob = vi
      .fn()
      .mockResolvedValue(ok({ encoding: 'base64', content: '', size: 1024 * 1024 + 1 }));
    const provider = new GitHubRepoProvider(fakeApi({ git: { getBlob } }), db);
    await expect(provider.getBlobContent(REF, BLOB)).resolves.toBeNull();
    await expect(provider.getBlobContent(REF, BLOB)).resolves.toBeNull();
    expect(getBlob).toHaveBeenCalledTimes(1);
  });

  it('traduce los errores', async () => {
    const getBlob = vi.fn().mockRejectedValue(httpError(401));
    await expect(
      new GitHubRepoProvider(fakeApi({ git: { getBlob } }), db).getBlobContent(REF, BLOB),
    ).rejects.toMatchObject({ code: 'GITHUB_AUTH' });
  });
});

describe('getBranch', () => {
  it('devuelve nombre y sha de la rama pedida', async () => {
    const getBranch = vi.fn().mockResolvedValue(ok({ name: 'equipo/main', commit: { sha: SHA } }));
    const provider = new GitHubRepoProvider(fakeApi({ repos: { getBranch } }), db);
    await expect(provider.getBranch(REF, 'equipo/main')).resolves.toEqual({
      name: 'equipo/main',
      sha: SHA,
    });
    expect(getBranch).toHaveBeenCalledWith({ owner: 'acme', repo: 'api', branch: 'equipo/main' });
  });

  it('devuelve null si no existe y traduce los demás errores', async () => {
    const getBranch = vi
      .fn()
      .mockRejectedValueOnce(httpError(404))
      .mockRejectedValueOnce(httpError(401));
    const provider = new GitHubRepoProvider(fakeApi({ repos: { getBranch } }), db);
    await expect(provider.getBranch(REF, 'no-existe')).resolves.toBeNull();
    await expect(provider.getBranch(REF, 'main')).rejects.toMatchObject({ code: 'GITHUB_AUTH' });
  });

  it('rechaza nombres que cambiarían la URL', async () => {
    const provider = new GitHubRepoProvider(fakeApi(), db);
    await expect(provider.getBranch(REF, '../main')).rejects.toThrow(/nombre de rama/);
    await expect(provider.getBranch(REF, '')).rejects.toThrow();
  });
});

describe('caché acotada', () => {
  const keys = (like: string) =>
    db
      .prepare<[string], { key: string }>(
        'SELECT key FROM core_gh_cache WHERE key LIKE ? ORDER BY key',
      )
      .all(like)
      .map((row) => row.key);
  const OTHER_SHA = 'b'.repeat(40);
  const OTHER_BLOB = 'f'.repeat(40);

  it('guarda solo la lista de commits del último sha pedido', async () => {
    const listCommits = vi.fn().mockResolvedValue(ok(rawCommits(1)));
    const provider = new GitHubRepoProvider(fakeApi({ repos: { listCommits } }), db);
    await provider.listCommits(REF, { ref: SHA });
    await provider.listCommits(REF, { ref: OTHER_SHA });
    expect(keys('%commits:%')).toEqual([`acme/api:commits:${OTHER_SHA}:`]);
  });

  it('con un árbol nuevo borra el anterior y los blobs que ya no están en él', async () => {
    const getTree = vi
      .fn()
      .mockResolvedValueOnce(
        ok({ truncated: false, tree: [{ path: 'a.test.ts', type: 'blob', sha: BLOB, size: 3 }] }),
      )
      .mockResolvedValueOnce(
        ok({
          truncated: false,
          tree: [{ path: 'b.test.ts', type: 'blob', sha: OTHER_BLOB, size: 3 }],
        }),
      );
    const getBlob = vi.fn().mockResolvedValue(ok({ encoding: 'base64', content: '', size: 0 }));
    const provider = new GitHubRepoProvider(fakeApi({ git: { getTree, getBlob } }), db);
    const otherRepo = { owner: 'acme', name: 'web' };

    await provider.getTree(REF, SHA);
    await provider.getBlobContent(REF, BLOB);
    await provider.getBlobContent(otherRepo, BLOB);
    await provider.getTree(REF, OTHER_SHA);

    expect(keys('acme/api:tree:%')).toEqual([`acme/api:tree:${OTHER_SHA}`]);
    expect(keys('acme/api:blob:%')).toEqual([]);
    // Otro repositorio no se toca.
    expect(keys('acme/web:blob:%')).toEqual([`acme/web:blob:${BLOB}`]);
  });

  it('conserva los blobs que siguen en el árbol nuevo', async () => {
    const tree = ok({ truncated: false, tree: [{ path: 'a.test.ts', type: 'blob', sha: BLOB }] });
    const getTree = vi.fn().mockResolvedValue(tree);
    const getBlob = vi.fn().mockResolvedValue(ok({ encoding: 'base64', content: '', size: 0 }));
    const provider = new GitHubRepoProvider(fakeApi({ git: { getTree, getBlob } }), db);
    await provider.getTree(REF, SHA);
    await provider.getBlobContent(REF, BLOB);
    await provider.getTree(REF, OTHER_SHA);
    await provider.getBlobContent(REF, BLOB);
    expect(getBlob).toHaveBeenCalledTimes(1);
  });
});
