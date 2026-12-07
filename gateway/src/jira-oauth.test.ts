import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { JIRA_WRITE_SCOPES, jiraOAuthApiUrl, type Db, type JiraFetch } from '@atalaya/core';
import { JiraConnection, defaultJiraConfig, defaultRepoConfig } from '@atalaya/contracts';
import { buildApp, type BuildAppOptions } from './app.js';
import { STATE_TTL_MS, createJiraConnection } from './jira/connection.js';
import { RESOURCES_URL, TOKEN_URL } from './jira/oauth-client.js';
import { createTestDb } from './test-db.js';
import { fakeGitHub } from './test-github.js';

const INTERNAL = 'tok-' + 'a1b2c3d4'.repeat(5);
const CLIENT_SECRET = 'CENTINELA_client_secret_000111222333';
const CODE = 'CENTINELA_codigo_de_autorizacion';
const SENTINEL = /CENTINELA_(client_secret|codigo|acceso|refresco)/;
const ORIGIN = 'http://127.0.0.1:5173';
const CLOUD = '11111111-2222-3333-4444-555555555555';

const READ_SCOPES = [
  'offline_access',
  'read:jira-work',
  'read:board-scope:jira-software',
  'read:sprint:jira-software',
  'read:project:jira',
];

const site = (id: string, name: string) => ({
  id,
  name,
  url: `https://${name}.atlassian.net`,
  scopes: ['read:jira-work'],
});

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

/** Autorización y API de Atlassian en memoria: cada refresco rota los dos tokens. */
function fakeAtlassian() {
  const state = {
    issued: 0,
    refreshes: 0,
    rejectRefresh: false,
    scopes: READ_SCOPES.join(' '),
    sites: [site(CLOUD, 'ejemplo')],
    refreshToken: '',
    accessToken: '',
    apiCalls: [] as { url: string; authorization: string }[],
  };
  const grant = () => {
    state.issued += 1;
    state.accessToken = `CENTINELA_acceso_${state.issued}`;
    state.refreshToken = `CENTINELA_refresco_${state.issued}`;
    return json({
      access_token: state.accessToken,
      refresh_token: state.refreshToken,
      expires_in: 3600,
      scope: state.scopes,
    });
  };
  const fetchFn: JiraFetch = async (url, init) => {
    const authorization = new Headers(init.headers).get('authorization') ?? '';
    if (url === TOKEN_URL) {
      const body = JSON.parse(String(init.body)) as Record<string, string>;
      if (body['client_secret'] !== CLIENT_SECRET) return json({ error: 'invalid_client' }, 401);
      if (body['grant_type'] === 'authorization_code') return grant();
      state.refreshes += 1;
      if (state.rejectRefresh || body['refresh_token'] !== state.refreshToken) {
        return json({ error: 'invalid_grant' }, 403);
      }
      return grant();
    }
    if (url === RESOURCES_URL) return json(state.sites);
    state.apiCalls.push({ url, authorization });
    if (authorization !== `Bearer ${state.accessToken}`) return json({}, 401);
    return json({ key: 'DEMO', name: 'Proyecto demo' });
  };
  return { state, fetchFn };
}

describe('Conexión OAuth de Jira', () => {
  let dir: string;
  let db: Db;
  let app: FastifyInstance;
  let logs: string[];
  let atlassian: ReturnType<typeof fakeAtlassian>;
  let bodies: string[];

  const tokenPath = () => join(dir, 'jira-oauth.json');
  const settings = () => ({
    clientId: 'cliente-de-prueba',
    clientSecret: CLIENT_SECRET,
    webBaseUrl: ORIGIN,
    tokenPath: tokenPath(),
  });

  async function start(options: Partial<BuildAppOptions> = {}) {
    app = await buildApp({
      db,
      internalToken: INTERNAL,
      tools: [],
      octokit: fakeGitHub(),
      jiraOAuth: settings(),
      jiraFetch: atlassian.fetchFn,
      logger: { level: 'trace', stream: { write: (message) => logs.push(message) } },
      ...options,
    });
  }

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'atalaya-oauth-'));
    db = createTestDb();
    logs = [];
    bodies = [];
    atlassian = fakeAtlassian();
  });
  afterEach(async () => {
    vi.useRealTimers();
    await app.close();
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });

  async function call(method: 'GET' | 'POST' | 'DELETE', url: string, payload?: object) {
    const res = await app.inject({
      method,
      url,
      ...(method === 'GET' ? {} : { headers: { origin: ORIGIN } }),
      ...(payload ? { payload } : {}),
    });
    bodies.push(res.body, JSON.stringify(res.headers));
    return res;
  }

  const beginAuthorization = async (query = '') => {
    const res = await call('GET', `/api/jira/oauth/start${query}`);
    expect(res.statusCode).toBe(302);
    return new URL(String(res.headers['location']));
  };
  const callback = (state: string) =>
    call('GET', `/api/jira/oauth/callback?state=${state}&code=${CODE}`);
  const connect = async () => {
    const url = await beginAuthorization();
    return callback(url.searchParams.get('state')!);
  };
  const connection = async () =>
    JiraConnection.parse((await call('GET', '/api/jira/connection')).json());

  async function linkedRepo(writeEnabled = false) {
    const created = await call('POST', '/api/repos', { owner: 'acme', name: 'api' });
    const { id } = created.json() as { id: number };
    const res = await app.inject({
      method: 'PUT',
      url: `/api/repos/${id}/config`,
      payload: { ...defaultRepoConfig(), jira: { ...defaultJiraConfig('DEMO'), writeEnabled } },
    });
    expect(res.statusCode).toBe(200);
    return id;
  }

  const expire = () =>
    db.prepare('UPDATE gateway_jira_connection SET expires_at = ?').run('2000-01-01T00:00:00.000Z');

  it('inicio, callback, lectura con bearer y desconexión, sin filtrar nada', async () => {
    await start();
    const repo = await linkedRepo();
    expect(await connection()).toMatchObject({ mode: 'none', oauthAvailable: true, status: null });

    const url = await beginAuthorization(`?repo=${repo}`);
    expect(url.origin + url.pathname).toBe('https://auth.atlassian.com/authorize');
    expect(url.searchParams.get('redirect_uri')).toBe(`${ORIGIN}/api/jira/oauth/callback`);
    expect(url.searchParams.get('scope')?.split(' ')).toEqual(READ_SCOPES);

    const back = await callback(url.searchParams.get('state')!);
    expect(back.headers['location']).toBe(`${ORIGIN}/repos/${repo}/settings?jira=ok`);
    expect(await connection()).toMatchObject({
      mode: 'oauth',
      status: 'connected',
      site: { cloudId: CLOUD, url: 'https://ejemplo.atlassian.net' },
      scopes: READ_SCOPES,
      writeScopesMissing: false,
    });
    expect((await call('GET', '/api/health')).json().jiraConfigured).toBe(true);

    const check = await call('POST', `/api/repos/${repo}/jira/check`);
    expect(check.statusCode).toBe(200);
    expect(atlassian.state.apiCalls).toEqual([
      {
        url: expect.stringMatching(new RegExp(`^${jiraOAuthApiUrl(CLOUD)}/.+/project/DEMO$`)),
        authorization: 'Bearer CENTINELA_acceso_1',
      },
    ]);

    // Ni la base, ni el archivo, ni los logs, ni las respuestas llevan un valor sensible.
    const rows = JSON.stringify(db.prepare('SELECT * FROM gateway_jira_connection').all());
    for (const text of [rows, readFileSync(tokenPath(), 'utf8'), logs.join(''), ...bodies]) {
      expect(text).not.toMatch(SENTINEL);
    }

    expect((await call('DELETE', '/api/jira/connection')).statusCode).toBe(200);
    expect(await connection()).toMatchObject({ mode: 'none', status: null });
    expect(db.prepare('SELECT * FROM gateway_jira_connection').all()).toEqual([]);
    expect(() => readFileSync(tokenPath())).toThrow();
  });

  it('rechaza un state desconocido, repetido o vencido', async () => {
    await start();
    const rejected = `${ORIGIN}/?jira=JIRA_OAUTH_STATE`;
    expect((await callback('inventado')).headers['location']).toBe(rejected);
    expect(atlassian.state.issued).toBe(0);

    const state = (await beginAuthorization()).searchParams.get('state')!;
    expect((await callback(state)).headers['location']).toBe(`${ORIGIN}/?jira=ok`);
    expect((await callback(state)).headers['location']).toBe(rejected);
    expect(atlassian.state.issued).toBe(1);

    vi.useFakeTimers({ toFake: ['Date'] });
    const late = (await beginAuthorization()).searchParams.get('state')!;
    vi.setSystemTime(Date.now() + STATE_TTL_MS + 1);
    expect((await callback(late)).headers['location']).toBe(rejected);
    expect(atlassian.state.issued).toBe(1);
  });

  it('dos pedidos simultáneos con el token vencido hacen un solo refresco', async () => {
    await start();
    const repo = await linkedRepo();
    await connect();
    expire();
    const check = () => call('POST', `/api/repos/${repo}/jira/check`);
    const results = await Promise.all([check(), check()]);
    expect(results.map((res) => res.statusCode)).toEqual([200, 200]);
    expect(atlassian.state.refreshes).toBe(1);
    expect(atlassian.state.apiCalls.map((c) => c.authorization)).toEqual([
      'Bearer CENTINELA_acceso_2',
      'Bearer CENTINELA_acceso_2',
    ]);
  });

  it('un 401 renueva el token y reintenta una vez', async () => {
    await start();
    const repo = await linkedRepo();
    await connect();
    atlassian.state.accessToken = 'otro';
    const res = await call('POST', `/api/repos/${repo}/jira/check`);
    expect(res.statusCode).toBe(200);
    expect(atlassian.state.refreshes).toBe(1);
    expect(atlassian.state.apiCalls).toHaveLength(2);
  });

  it('un refresco rechazado deja needs_reconnect y no pasa al token de API', async () => {
    await start({
      jira: { baseUrl: 'https://ejemplo.atlassian.net', email: 'a@b.test', apiToken: 'x' },
    });
    const repo = await linkedRepo();
    await connect();
    expire();
    atlassian.state.rejectRefresh = true;

    const res = await call('POST', `/api/repos/${repo}/jira/check`);
    expect(res.json()).toMatchObject({ code: 'JIRA_AUTH' });
    expect(res.json().message).toContain('conectar');
    expect(await connection()).toMatchObject({ mode: 'oauth', status: 'needs_reconnect' });

    await call('POST', `/api/repos/${repo}/jira/check`);
    expect(atlassian.state.refreshes).toBe(1);
    expect(atlassian.state.apiCalls).toEqual([]);
  });

  it('la conexión sobrevive a un reinicio; un archivo dañado pide reconectar sin caerse', async () => {
    await start();
    await connect();
    await app.close();
    await start();
    expect(await connection()).toMatchObject({ status: 'connected' });

    await app.close();
    writeFileSync(tokenPath(), 'basura');
    await start();
    expect(await connection()).toMatchObject({ status: 'needs_reconnect' });
  });

  it('con otro client secret el archivo no se descifra', async () => {
    await start();
    await connect();
    await app.close();
    await start({ jiraOAuth: { ...settings(), clientSecret: 'otro-secreto' } });
    expect(await connection()).toMatchObject({ status: 'needs_reconnect' });
  });

  it('quitar la app OAuth un rato no pierde la conexión', async () => {
    await start();
    await connect();
    await app.close();
    await start({ jiraOAuth: null });
    expect(await connection()).toMatchObject({ status: 'needs_reconnect' });
    await app.close();
    await start();
    expect(await connection()).toMatchObject({ status: 'connected' });
  });

  it('un repo con la configuración dañada no rompe la conexión', async () => {
    await start();
    await linkedRepo(true);
    await connect();
    db.prepare('INSERT INTO gateway_repos (owner, name, config_json) VALUES (?, ?, ?)').run(
      'acme',
      'rota',
      'no es json',
    );
    expect(await connection()).toMatchObject({ status: 'connected' });
    expect((await beginAuthorization()).searchParams.get('scope')).toContain('write:jira-work');
  });

  it('con varios sitios pide elegir uno de los autorizados', async () => {
    atlassian.state.sites = [site(CLOUD, 'ejemplo'), site('otro-id', 'segundo')];
    await start();
    await connect();
    expect(await connection()).toMatchObject({ mode: 'none', status: 'needs_site' });
    expect((await connection()).sites.map((s) => s.name)).toEqual(['ejemplo', 'segundo']);

    const bad = await call('POST', '/api/jira/connection/site', { cloudId: 'ajeno' });
    expect(bad.json()).toMatchObject({ code: 'JIRA_OAUTH_SITE' });
    const ok = await call('POST', '/api/jira/connection/site', { cloudId: 'otro-id' });
    expect(ok.json()).toMatchObject({ status: 'connected', site: { name: 'segundo' } });
  });

  it('pide permisos de escritura solo con un repo que la habilite, y avisa si faltan', async () => {
    await start();
    await connect();
    await linkedRepo(true);
    expect(await connection()).toMatchObject({ writeScopesMissing: true });
    const scopes = (await beginAuthorization()).searchParams.get('scope')?.split(' ');
    expect(scopes).toEqual([...READ_SCOPES, ...JIRA_WRITE_SCOPES]);
  });

  it('un permiso que falta es JIRA_SCOPE_MISSING con su nombre', async () => {
    atlassian.state.scopes = 'offline_access';
    await start();
    const repo = await linkedRepo();
    await connect();
    const res = await call('POST', `/api/repos/${repo}/jira/check`);
    expect(res.json()).toMatchObject({ code: 'JIRA_SCOPE_MISSING' });
    expect(res.json().message).toContain('read:jira-work');
  });

  it('desconectar y elegir sitio exigen el Origin de la web', async () => {
    await start();
    await connect();
    const res = await app.inject({
      method: 'DELETE',
      url: '/api/jira/connection',
      headers: { origin: 'https://otro.test' },
    });
    expect(res.statusCode).toBe(403);
    expect(await connection()).toMatchObject({ status: 'connected' });
  });

  it('la ruta interna entrega un token vigente solo con el token interno', async () => {
    await start();
    expect((await app.inject({ url: '/internal/jira/credentials' })).statusCode).toBe(401);
    const get = () =>
      app.inject({
        url: '/internal/jira/credentials',
        headers: { 'x-atalaya-internal-token': INTERNAL },
      });
    expect((await get()).json()).toMatchObject({ code: 'JIRA_NOT_CONNECTED' });
    await connect();
    expire();
    expect((await get()).json()).toMatchObject({
      accessToken: 'CENTINELA_acceso_2',
      apiBaseUrl: `https://api.atlassian.com/ex/jira/${CLOUD}`,
      siteUrl: 'https://ejemplo.atlassian.net',
    });
    expect(logs.join('')).not.toMatch(SENTINEL);
  });

  it('sin app OAuth configurada vuelve a la web con el motivo', async () => {
    await start({ jiraOAuth: null });
    const res = await call('GET', '/api/jira/oauth/start');
    expect(res.headers['location']).toBe('/?jira=JIRA_OAUTH_NOT_CONFIGURED');
    expect(await connection()).toMatchObject({ oauthAvailable: false, mode: 'none' });
  });

  it('si la carpeta de datos no admite escribir, no manda a Atlassian', async () => {
    const blocked = join(dir, 'archivo');
    writeFileSync(blocked, '');
    await start({ jiraOAuth: { ...settings(), tokenPath: join(blocked, 'jira-oauth.json') } });
    const res = await call('GET', '/api/jira/oauth/start');
    expect(res.headers['location']).toBe(`${ORIGIN}/?jira=JIRA_OAUTH_STORAGE`);
  });

  it('desconectar durante una renovación no vuelve a guardar la conexión', async () => {
    await start();
    await connect();
    expire();
    const service = createJiraConnection({
      db,
      oauth: settings(),
      apiTokenAvailable: false,
      wantsWrite: () => false,
      fetchFn: atlassian.fetchFn,
    });
    const pending = service.credentials();
    service.disconnect();
    await expect(pending).rejects.toMatchObject({ code: 'JIRA_AUTH' });
    expect(db.prepare('SELECT * FROM gateway_jira_connection').all()).toEqual([]);
    expect(() => readFileSync(tokenPath())).toThrow();
  });
});
