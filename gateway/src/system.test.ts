import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Db, GitHubApi } from '@atalaya/core';
import { instanceInfoSchema, versionStatusSchema } from '@atalaya/contracts';
import { buildApp, type BuildAppOptions } from './app.js';
import { readHead } from './installation.js';
import { createTestDb } from './test-db.js';
import { fakeGitHub } from './test-github.js';

const REPO = { owner: 'organizacion', name: 'proyecto' };
const INSTALLED = 'a'.repeat(40);
const HEAD = 'b'.repeat(40);
const HOUR = 60 * 60_000;
const ago = (ms: number) => new Date(Date.now() - ms).toISOString();

function github(comparison: unknown): GitHubApi {
  return fakeGitHub({
    repos: {
      compareCommitsWithBasehead: async () => {
        if (comparison instanceof Error) throw comparison;
        return { data: comparison };
      },
    },
  });
}

const identical = { status: 'identical', ahead_by: 0, commits: [] };
const ahead = (age: number) => ({
  status: 'ahead',
  ahead_by: 1,
  commits: [{ sha: HEAD, commit: { message: 'Cambio\n\ncuerpo', committer: { date: ago(age) } } }],
});

describe('GET /api/system/version', () => {
  let root: string;
  let db: Db;
  let app: FastifyInstance | null = null;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'atalaya-version-'));
    db = createTestDb();
  });
  afterEach(async () => {
    await app?.close();
    db.close();
    rmSync(root, { recursive: true, force: true });
  });

  const write = (path: string, content: unknown) => {
    const file = join(root, path);
    mkdirSync(join(file, '..'), { recursive: true });
    writeFileSync(file, typeof content === 'string' ? content : JSON.stringify(content));
  };
  const updater = (file: string, content: unknown) =>
    write(`operacion/actualizador/${file}`, content);
  const installed = (extra: Record<string, unknown> = {}) =>
    updater('estado.json', { instalado: INSTALLED, ...extra });

  async function version(octokit?: GitHubApi, updateRepo: BuildAppOptions['updateRepo'] = REPO) {
    app = await buildApp({
      db,
      internalToken: 'x'.repeat(40),
      tools: [],
      installDir: root,
      updateRepo,
      ...(octokit ? { octokit } : {}),
      logger: { level: 'silent' },
    });
    const res = await app.inject({ method: 'GET', url: '/api/system/version' });
    expect(res.statusCode).toBe(200);
    return versionStatusSchema.parse(res.json());
  }

  it('al día, con lo que anotó el actualizador', async () => {
    installed();
    updater('agenda.json', { revision: Date.now(), automatica: Date.now() - HOUR });
    updater(
      'actualizacion.log',
      '2026-03-15T07:00:00.000Z Resultado: error.\nsalida de npm\n' +
        '2026-03-15T08:00:00.000Z Resultado: actualizada.\n',
    );
    const status = await version(github(identical));
    expect(status.state).toBe('up-to-date');
    expect(status.installed).toBe(INSTALLED);
    expect(status.updater?.stale).toBe(false);
    expect(status.updater?.lastResult).toEqual({
      at: '2026-03-15T08:00:00.000Z',
      result: 'actualizada',
    });
  });

  it('un cambio reciente, posterior a la última corrida, está pendiente', async () => {
    installed();
    updater('agenda.json', { revision: Date.now(), automatica: Date.now() - 5 * HOUR });
    const status = await version(github(ahead(HOUR)));
    expect(status.state).toBe('pending');
    expect(status.remote).toMatchObject({ ok: true, head: HEAD, totalPending: 1 });
    expect(status.remote.ok && status.remote.pending[0]?.title).toBe('Cambio');
  });

  it.each([
    ['la corrida ya pasó', 2 * HOUR, HOUR],
    ['tiene más de un día', 30 * HOUR, 40 * HOUR],
  ])('está atrasada si %s', async (_caso, age, lastRun) => {
    installed();
    updater('agenda.json', { revision: Date.now() - HOUR, automatica: Date.now() - lastRun });
    const status = await version(github(ahead(age)));
    expect(status.state).toBe('overdue');
    expect(status.updater?.stale).toBe(true);
  });

  it('informa una actualización fallida o en marcha', async () => {
    installed({ fallido: HEAD });
    expect((await version(github(ahead(HOUR)))).state).toBe('failed');
    await app?.close();
    updater('senal.json', { latido: Date.now() });
    const status = await version(github(ahead(HOUR)));
    expect(status.state).toBe('updating');
    expect(status.updater?.stale).toBe(false);
  });

  it('sin actualizador usa el commit de HEAD', async () => {
    write('.git/HEAD', 'ref: refs/heads/main\n');
    write('.git/packed-refs', `${INSTALLED} refs/heads/main\n`);
    const status = await version(github(ahead(40 * HOUR)));
    expect(status).toMatchObject({ state: 'pending', installed: INSTALLED, updater: null });
  });

  it('avisa si lo instalado se separó de main', async () => {
    installed();
    const status = await version(github({ status: 'diverged', ahead_by: 0, commits: [] }));
    expect(status.state).toBe('diverged');
  });

  it.each([
    ['sin token', undefined],
    ['si GitHub falla', github(Object.assign(new Error('x'), { status: 500 }))],
    ['si GitHub responde otra cosa', github({ raro: true })],
  ])('%s no se puede comparar', async (_caso, octokit) => {
    installed();
    const status = await version(octokit);
    expect(status.state).toBe('unknown');
    expect(status.remote.ok).toBe(false);
  });

  it('compara contra el repositorio configurado en UPDATE_REPO', async () => {
    installed();
    const calls: string[] = [];
    const octokit = fakeGitHub({
      repos: {
        compareCommitsWithBasehead: async (params: { owner: string; repo: string }) => {
          calls.push(`${params.owner}/${params.repo}`);
          return { data: identical };
        },
      },
    });
    expect((await version(octokit)).state).toBe('up-to-date');
    expect(calls).toEqual(['organizacion/proyecto']);
  });

  it('sin UPDATE_REPO no consulta GitHub y dice qué falta', async () => {
    installed();
    const status = await version(github(identical), null);
    expect(status.state).toBe('unknown');
    expect(status.remote).toMatchObject({
      ok: false,
      message: expect.stringContaining('UPDATE_REPO'),
    });
  });

  it('sin saber qué hay instalado lo dice', async () => {
    const status = await version(github(identical));
    expect(status).toMatchObject({ state: 'unknown', installed: null });
  });

  it('no sigue referencias fuera de .git/refs/heads', () => {
    write('.git/HEAD', 'ref: refs/heads/../../secreto\n');
    write('secreto', INSTALLED);
    expect(readHead(root)).toBeNull();
    write('.git/HEAD', `${INSTALLED}\n`);
    expect(readHead(root)).toBe(INSTALLED);
  });
});

describe('GET /api/system/instance', () => {
  const run = async (extra: Partial<BuildAppOptions>) => {
    const db = createTestDb();
    const app = await buildApp({
      db,
      internalToken: 'x'.repeat(40),
      tools: [],
      logger: { level: 'silent' },
      ...extra,
    });
    const res = await app.inject({ method: 'GET', url: '/api/system/instance' });
    await app.close();
    db.close();
    expect(res.statusCode).toBe(200);
    return instanceInfoSchema.parse(res.json());
  };

  it('en una instalación local no hay acceso público y la corrida es a las 04:00', async () => {
    expect(await run({})).toEqual({
      accessEnabled: false,
      publicHostname: null,
      updateTime: '04:00',
    });
  });

  it('con Access informa el dominio publicado y la hora configurada', async () => {
    const info = await run({
      access: {
        publicHostname: 'atalaya.ejemplo.test',
        teamDomain: 'equipo-falso.cloudflareaccess.com',
        audience: 'a'.repeat(64),
      },
      updateTime: '02:15',
    });
    expect(info).toEqual({
      accessEnabled: true,
      publicHostname: 'atalaya.ejemplo.test',
      updateTime: '02:15',
    });
  });
});
