import { afterEach, describe, expect, it, vi } from 'vitest';
import { defaultRepoConfig, JiraConfig, TraceMatrixSettings } from '@atalaya/contracts';
import { openDatabase, type Db, type RepoProvider } from '@atalaya/core';
import { migrate } from '../db.js';
import type { OpenedRepo } from '../repo-access.js';
import { ScanRunner } from './runner.js';
import { ScanStore } from './store.js';

// La parte del runner que la app no alcanza: errores que no son de GitHub ni de la matriz.

const NOW = new Date('2026-12-13T15:00:00.000Z');
const opened: Db[] = [];
afterEach(() => {
  for (const db of opened.splice(0)) if (db.open) db.close();
});

function setup(provider: Partial<RepoProvider>) {
  const db = openDatabase({ path: ':memory:' });
  opened.push(db);
  migrate(db);
  const scans = new ScanStore(db);
  const log = { error: vi.fn() };
  const runner = new ScanRunner(scans, () => NOW, log as never);
  const config = defaultRepoConfig();
  config.jira = JiraConfig.parse({ projectKey: 'DEMO' });
  const repo: OpenedRepo = {
    repo: { id: 1, owner: 'acme', name: 'api', config, createdAt: 'x', updatedAt: 'x' },
    jira: config.jira,
    provider: provider as RepoProvider,
    settings: TraceMatrixSettings.parse({}),
  };
  return { db, scans, log, runner, repo };
}

describe('ScanRunner', () => {
  it('un error inesperado deja el escaneo fallido con un mensaje genérico y lo registra', async () => {
    const { scans, log, runner, repo } = setup({
      getRepo: async () => {
        throw new TypeError('detalle interno');
      },
    });
    const { scanId } = runner.start(repo);
    await runner.idle();
    const scan = scans.get(scanId);
    expect(scan).toMatchObject({ status: 'failed', error: { code: 'SCAN_FAILED' } });
    expect(JSON.stringify(scan)).not.toContain('detalle interno');
    expect(log.error).toHaveBeenCalledTimes(1);
  });

  it('si la base ya se cerró, registra el error y no rompe', async () => {
    let fail!: (error: Error) => void;
    const { db, log, runner, repo } = setup({
      getRepo: () => new Promise((_, reject) => (fail = reject)),
    });
    runner.start(repo);
    db.close();
    fail(new TypeError('x'));
    await runner.idle();
    expect(log.error).toHaveBeenCalledTimes(2);
  });

  /** Un proveedor que no responde hasta que el test lo suelta. */
  function held() {
    const releases: (() => void)[] = [];
    const getRepo = vi.fn(
      () =>
        new Promise<never>((_, reject) => releases.push(() => reject(new TypeError('cortado')))),
    );
    return { getRepo, releases };
  }
  const tick = () => new Promise((done) => setTimeout(done, 0));

  it.each<[string, (repo: OpenedRepo) => OpenedRepo, string | null]>([
    ['un refresh', (repo) => repo, null],
    [
      'otra configuración',
      (repo) => ({ ...repo, settings: { ...repo.settings, testGlobs: ['otros/**'] } }),
      NOW.toISOString(),
    ],
  ])('%s no usa el escaneo en curso: lo espera y lanza otro', async (_, change, since) => {
    const { getRepo, releases } = held();
    const { runner, repo } = setup({ getRepo });
    runner.start(repo);
    const ensured = runner.ensure(change(repo), since).catch((error: unknown) => error);
    await tick();
    expect(getRepo).toHaveBeenCalledTimes(1);
    releases[0]!();
    await tick();
    expect(getRepo).toHaveBeenCalledTimes(2);
    releases[1]!();
    await ensured;
  });

  it('con la misma configuración y sin refresh usa el que está en curso', async () => {
    const { getRepo, releases } = held();
    const { runner, repo } = setup({ getRepo });
    runner.start(repo);
    const ensured = runner.ensure(repo, NOW.toISOString()).catch((error: unknown) => error);
    await tick();
    releases[0]!();
    await ensured;
    expect(getRepo).toHaveBeenCalledTimes(1);
  });
});
