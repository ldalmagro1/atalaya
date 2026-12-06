import type { FastifyInstance } from 'fastify';
import { SignJWT, createLocalJWKSet, exportJWK, generateKeyPair } from 'jose';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { accessAlertsResponseSchema } from '@atalaya/contracts';
import { maskEmail } from './access-alerts.js';
import { buildApp, type BuildAppOptions } from './app.js';
import { createTestDb } from './test-db.js';

const TOKEN = 'tok-' + '0a1b2c3d'.repeat(5);
const PUBLIC_HOSTNAME = 'atalaya.ejemplo.test';
const ACCESS = {
  publicHostname: PUBLIC_HOSTNAME,
  teamDomain: 'equipo-falso.cloudflareaccess.com',
  audience: 'a'.repeat(64),
  mcpAudience: 'c'.repeat(64),
  allowedEmail: 'persona@ejemplo.test',
};
/** Como los emite Cloudflare: el mismo pase puede traer las dos audiencias. */
const BOTH = [ACCESS.audience, ACCESS.mcpAudience];
const LOCAL = '127.0.0.1:3001';

type PrivateKey = Awaited<ReturnType<typeof generateKeyPair>>['privateKey'];

let privateKey: PrivateKey;
let keys: NonNullable<BuildAppOptions['accessKeys']>;

beforeAll(async () => {
  const pair = await generateKeyPair('RS256');
  privateKey = pair.privateKey;
  const jwk = { ...(await exportJWK(pair.publicKey)), kid: 'clave-1', alg: 'RS256' };
  keys = createLocalJWKSet({ keys: [jwk] });
});

function sign(claims: Record<string, unknown> = {}): Promise<string> {
  return new SignJWT({ email: ACCESS.allowedEmail, ...claims })
    .setProtectedHeader({ alg: 'RS256', kid: 'clave-1' })
    .setIssuer(`https://${ACCESS.teamDomain}`)
    .setAudience(BOTH)
    .setExpirationTime('5m')
    .sign(privateKey);
}

const browser = () => sign();
const claude = () => sign({ oauth: {} });

describe('separación de pases y alertas de acceso', () => {
  let gateway: FastifyInstance;
  let logs: string[];

  function build(options: Partial<BuildAppOptions> = {}) {
    return buildApp({
      db: createTestDb(),
      internalToken: TOKEN,
      tools: [],
      access: ACCESS,
      accessKeys: keys,
      logger: { level: 'debug', stream: { write: (message) => logs.push(message) } },
      ...options,
    });
  }

  beforeEach(async () => {
    logs = [];
    gateway = await build();
  });
  afterEach(() => gateway.close());

  const send = async (token: string, method: 'GET' | 'POST', url: string) =>
    gateway.inject({
      method,
      url,
      headers: {
        host: PUBLIC_HOSTNAME,
        accept: 'application/json, text/event-stream',
        'cf-access-jwt-assertion': token,
      },
      ...(method === 'POST' ? { payload: { jsonrpc: '2.0', id: 1, method: 'ping' } } : {}),
    });

  const alerts = async () => {
    const res = await gateway.inject({
      method: 'GET',
      url: '/api/access/alerts',
      headers: { host: LOCAL },
    });
    return accessAlertsResponseSchema.parse(res.json()).alerts;
  };

  it('el pase del navegador sirve en la API y el de Claude Code solo en /mcp', async () => {
    expect((await send(await browser(), 'GET', '/api/tools')).statusCode).toBe(200);
    expect((await send(await claude(), 'POST', '/mcp')).statusCode).toBe(200);

    for (const url of ['/api/tools', '/api/access/alerts', '/mcp/otra']) {
      const res = await send(await claude(), 'GET', url);
      expect(res.statusCode, url).toBe(403);
      expect(res.json().code).toBe('ACCESS_TOKEN_NOT_ALLOWED');
    }
    expect(await alerts()).toEqual([]);
  });

  it('un POST /mcp sin la marca se rechaza y deja una sola alerta que cuenta repeticiones', async () => {
    for (let i = 0; i < 2; i += 1) {
      const res = await send(await browser(), 'POST', '/mcp');
      expect(res.statusCode).toBe(403);
      expect(res.json().code).toBe('ACCESS_TOKEN_NOT_ALLOWED');
    }
    expect(await alerts()).toMatchObject([
      { kind: 'missing_oauth', route: '/mcp', detail: '', occurrences: 2 },
    ]);
  });

  it('abrir /mcp en el navegador se rechaza sin alertar', async () => {
    expect((await send(await browser(), 'GET', '/mcp')).statusCode).toBe(403);
    expect(await alerts()).toEqual([]);
  });

  it.each([
    ['de otro correo', { email: 'intrusa@otro.test' }, 'i***@otro.test'],
    ['sin correo', { email: undefined }, 'sin correo'],
  ])('rechaza un pase %s y lo alerta sin guardar el correo', async (_caso, claims, detail) => {
    for (const [method, url, extra] of [
      ['GET', '/api/tools', {}],
      ['POST', '/mcp', { oauth: {} }],
    ] as const) {
      const res = await send(await sign({ ...claims, ...extra }), method, url);
      expect(res.statusCode, url).toBe(403);
      expect(res.json().code).toBe('ACCESS_EMAIL_NOT_ALLOWED');
    }
    expect(await alerts()).toMatchObject([{ kind: 'foreign_email', detail, occurrences: 2 }]);
    expect(logs.join('')).not.toContain('intrusa@otro.test');
  });

  it('el correo no distingue mayúsculas', async () => {
    const res = await send(await sign({ email: 'Persona@Ejemplo.TEST' }), 'GET', '/api/tools');
    expect(res.statusCode).toBe(200);
  });

  it('se descarta una vez; si vuelve a pasar, es una alerta nueva', async () => {
    await send(await browser(), 'POST', '/mcp');
    const [first] = await alerts();
    const dismiss = () =>
      gateway.inject({
        method: 'POST',
        url: `/api/access/alerts/${first!.id}/dismiss`,
        headers: { host: LOCAL },
      });
    expect((await dismiss()).json()).toEqual({ alerts: [] });
    expect((await dismiss()).json().code).toBe('ALERT_NOT_FOUND');

    await send(await browser(), 'POST', '/mcp');
    expect(await alerts()).toMatchObject([{ occurrences: 1 }]);
  });

  it('sin correo autorizado, el acceso público queda cerrado', async () => {
    const closed = await build({ access: { ...ACCESS, allowedEmail: null } });
    for (const [method, url] of [
      ['GET', '/api/tools'],
      ['POST', '/mcp'],
    ] as const) {
      const res = await closed.inject({
        method,
        url,
        headers: { host: PUBLIC_HOSTNAME, 'cf-access-jwt-assertion': await claude() },
      });
      expect(res.statusCode, url).toBe(403);
      expect(res.json().code).toBe('ACCESS_NOT_CONFIGURED');
    }
    expect(logs.join('')).toContain('Falta ACCESS_ALLOWED_EMAIL');
    await closed.close();
  });

  it('oculta el correo dejando la primera letra y el dominio', () => {
    expect(maskEmail('alguien@ejemplo.test')).toBe('a***@ejemplo.test');
    expect(maskEmail('sin-arroba')).toBe('s***');
  });
});
