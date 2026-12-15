import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Db, GitHubApi } from '@atalaya/core';
import { Repo, RepoBranches, RepoReadme, defaultRepoConfig } from '@atalaya/contracts';
import { buildApp } from './app.js';
import { createTestDb } from './test-db.js';
import { fakeGitHub } from './test-github.js';

const INTERNAL = 'tok-' + 'a1b2c3d4'.repeat(5);

describe('README y textos del repositorio', () => {
  let app: FastifyInstance;
  let db: Db;

  async function start(octokit: GitHubApi | undefined = fakeGitHub()) {
    db = createTestDb();
    app = await buildApp({
      db,
      internalToken: INTERNAL,
      tools: [],
      octokit,
      logger: { level: 'silent' },
    });
  }
  afterEach(async () => {
    await app.close();
    db.close();
  });

  const createRepo = async () =>
    Repo.parse(
      (
        await app.inject({
          method: 'POST',
          url: '/api/repos',
          payload: { owner: 'acme', name: 'api' },
        })
      ).json(),
    );
  const readme = (id: number) => app.inject({ url: `/api/repos/${id}/readme` });
  const withContent = (getContent: GitHubApi['repos']['getContent']) => {
    const base = fakeGitHub();
    return fakeGitHub({ repos: { ...base.repos, getContent } });
  };

  it('devuelve el README.md de la raíz', async () => {
    const getContent = vi.fn().mockResolvedValue({
      data: { type: 'file', encoding: 'base64', content: Buffer.from('# Hola').toString('base64') },
    });
    await start(withContent(getContent));
    const repo = await createRepo();
    const res = await readme(repo.id);
    expect(res.statusCode).toBe(200);
    expect(RepoReadme.parse(res.json())).toEqual({ content: '# Hola' });
  });

  it('sin README responde content null', async () => {
    await start(withContent(vi.fn().mockRejectedValue({ status: 404 })));
    const repo = await createRepo();
    expect((await readme(repo.id)).json()).toEqual({ content: null });
  });

  it('lista las ramas de origin del repositorio', async () => {
    const listBranches = vi.fn().mockResolvedValue({
      data: [
        { name: 'main', commit: { sha: 'a'.repeat(40) } },
        { name: 'develop', commit: { sha: 'b'.repeat(40) } },
      ],
    });
    const base = fakeGitHub();
    await start(fakeGitHub({ repos: { ...base.repos, listBranches } }));
    const repo = await createRepo();
    const res = await app.inject({ url: `/api/repos/${repo.id}/branches` });
    expect(res.statusCode).toBe(200);
    expect(RepoBranches.parse(res.json())).toEqual({
      branches: ['main', 'develop'],
      truncated: false,
    });
    expect((await app.inject({ url: '/api/repos/99/branches' })).json()).toMatchObject({
      code: 'REPO_NOT_FOUND',
    });
  });

  it('las ramas sin token: 503 GITHUB_NOT_CONFIGURED', async () => {
    db = createTestDb();
    app = await buildApp({ db, internalToken: INTERNAL, tools: [], logger: { level: 'silent' } });
    expect((await app.inject({ url: '/api/repos/1/branches' })).statusCode).toBe(503);
  });

  it('repo no registrado: 404', async () => {
    await start();
    expect((await readme(99)).json()).toMatchObject({ code: 'REPO_NOT_FOUND' });
  });

  it('sin token: 503 GITHUB_NOT_CONFIGURED', async () => {
    db = createTestDb();
    app = await buildApp({ db, internalToken: INTERNAL, tools: [], logger: { level: 'silent' } });
    const res = await readme(1);
    expect(res.statusCode).toBe(503);
    expect(res.json()).toMatchObject({ code: 'GITHUB_NOT_CONFIGURED' });
  });

  it('la descripción y el contexto se guardan y llegan a las herramientas', async () => {
    await start();
    const repo = await createRepo();
    const config = { ...defaultRepoConfig(), description: 'Una API.', context: '# Reglas' };
    const saved = await app.inject({
      method: 'PUT',
      url: `/api/repos/${repo.id}/config`,
      payload: config,
    });
    expect(saved.statusCode).toBe(200);
    const internal = await app.inject({
      url: '/internal/repos/acme/api',
      headers: { 'x-atalaya-internal-token': INTERNAL },
    });
    expect(Repo.parse(internal.json()).config).toEqual(config);
  });

  it('un PUT sin contexto se rechaza en lugar de borrarlo', async () => {
    await start();
    const repo = await createRepo();
    const { context, ...incomplete } = defaultRepoConfig();
    void context;
    const res = await app.inject({
      method: 'PUT',
      url: `/api/repos/${repo.id}/config`,
      payload: incomplete,
    });
    expect(res.statusCode).toBe(400);
  });
});
