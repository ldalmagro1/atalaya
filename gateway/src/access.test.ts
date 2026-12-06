import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { SignJWT, createLocalJWKSet, errors, exportJWK, generateKeyPair } from 'jose';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { SESSION_ERROR_CODES, publicOrigin } from '@atalaya/contracts';
import { PUBLIC_REQUESTS_PER_MINUTE, accessCertsUrl } from './access.js';
import { allowedHosts, buildApp, type BuildAppOptions } from './app.js';
import { startMcpService, TOKEN as SERVICE_TOKEN } from './mcp-test-service.js';
import { createTestDb } from './test-db.js';

const TOKEN = 'tok-' + '0a1b2c3d'.repeat(5);
const PUBLIC_HOSTNAME = 'atalaya.ejemplo.test';
const PUBLIC_ORIGIN = publicOrigin(PUBLIC_HOSTNAME);
const ACCESS = {
  publicHostname: PUBLIC_HOSTNAME,
  teamDomain: 'equipo-falso.cloudflareaccess.com',
  audience: 'a'.repeat(64),
  allowedEmail: 'persona@ejemplo.test',
};
const ISSUER = `https://${ACCESS.teamDomain}`;
const LOCAL = '127.0.0.1:3001';

type PrivateKey = Awaited<ReturnType<typeof generateKeyPair>>['privateKey'];

let privateKey: PrivateKey;
let foreignKey: PrivateKey;
let keys: NonNullable<BuildAppOptions['accessKeys']>;
let webDir: string;

beforeAll(async () => {
  const pair = await generateKeyPair('RS256');
  privateKey = pair.privateKey;
  foreignKey = (await generateKeyPair('RS256')).privateKey;
  const jwk = { ...(await exportJWK(pair.publicKey)), kid: 'clave-1', alg: 'RS256' };
  keys = createLocalJWKSet({ keys: [jwk] });
  webDir = mkdtempSync(join(tmpdir(), 'atalaya-web-'));
  writeFileSync(join(webDir, 'index.html'), '<!doctype html><title>Atalaya</title>');
});
afterAll(() => rmSync(webDir, { recursive: true, force: true }));

interface Claims {
  issuer?: string;
  audience?: string;
  /** Segundos desde ahora; `null` para un token sin `exp`. */
  expiresIn?: number | null;
  kid?: string;
}

function sign(claims: Claims = {}, key: PrivateKey = privateKey): Promise<string> {
  const { issuer = ISSUER, audience = ACCESS.audience, expiresIn = 300, kid = 'clave-1' } = claims;
  const now = Math.floor(Date.now() / 1000);
  const jwt = new SignJWT({ email: 'persona@ejemplo.test' })
    .setProtectedHeader({ alg: 'RS256', kid })
    .setIssuer(issuer)
    .setAudience(audience)
    .setIssuedAt(now - 600);
  if (expiresIn !== null) jwt.setExpirationTime(now + expiresIn);
  return jwt.sign(key);
}

function build(options: Partial<BuildAppOptions> = {}): Promise<FastifyInstance> {
  return buildApp({
    db: createTestDb(),
    internalToken: TOKEN,
    tools: [],
    allowedHosts: allowedHosts(3001),
    access: ACCESS,
    accessKeys: keys,
    webDir,
    logger: { level: 'silent' },
    ...options,
  });
}

/** Cabeceras de un pedido que llega por el túnel con una sesión válida. */
async function published(extra: Record<string, string> = {}) {
  return { host: PUBLIC_HOSTNAME, 'cf-access-jwt-assertion': await sign(), ...extra };
}

describe('Cloudflare Access', () => {
  let gateway: FastifyInstance;

  beforeEach(async () => {
    gateway = await build();
  });
  afterEach(() => gateway.close());

  it('descarga las claves del equipo configurado', () => {
    expect(accessCertsUrl(ACCESS.teamDomain).href).toBe(
      'https://equipo-falso.cloudflareaccess.com/cdn-cgi/access/certs',
    );
  });

  it('limita los pedidos públicos, también los rechazados, y no los locales', async () => {
    const anonymous = {
      method: 'GET',
      url: '/api/tools',
      headers: { host: PUBLIC_HOSTNAME },
    } as const;
    for (let i = 0; i < PUBLIC_REQUESTS_PER_MINUTE; i += 1) {
      expect((await gateway.inject(anonymous)).statusCode).toBe(401);
    }

    for (const headers of [await published(), { host: LOCAL, 'cf-ray': 'abc' }]) {
      const res = await gateway.inject({ method: 'GET', url: '/', headers });
      expect(res.statusCode).toBe(429);
      expect(res.json().code).toBe('RATE_LIMITED');
    }
    const local = await gateway.inject({
      method: 'GET',
      url: '/api/tools',
      headers: { host: LOCAL },
    });
    expect(local.statusCode).toBe(200);
  });

  it.each([PUBLIC_HOSTNAME, `${PUBLIC_HOSTNAME}:443`, PUBLIC_HOSTNAME.toUpperCase()])(
    'con un JWT válido deja pasar la API y la web con Host %s',
    async (host) => {
      const headers = await published({ host });
      for (const url of ['/api/tools', '/', '/configuracion']) {
        const res = await gateway.inject({ method: 'GET', url, headers });
        expect(res.statusCode, url).toBe(200);
      }
    },
  );

  it.each(['/api/tools', '/api/health', '/', '/internal/repos', '/no-existe', '/api/no-existe'])(
    'sin JWT responde 401 en %s',
    async (url) => {
      const res = await gateway.inject({
        method: 'GET',
        url,
        headers: { host: PUBLIC_HOSTNAME },
      });
      expect(res.statusCode).toBe(401);
      expect(res.json().code).toBe('ACCESS_TOKEN_REQUIRED');
      expect(SESSION_ERROR_CODES).toContain(res.json().code);
    },
  );

  it.each([
    ['firmado con otra clave', () => sign({}, foreignKey)],
    ['con un kid desconocido', () => sign({ kid: 'otra' })],
    ['con otro emisor', () => sign({ issuer: 'https://otro.cloudflareaccess.com' })],
    ['para otra aplicación', () => sign({ audience: 'b'.repeat(64) })],
    ['vencido', () => sign({ expiresIn: -60 })],
    ['sin vencimiento', () => sign({ expiresIn: null })],
    ['que no es un JWT', () => Promise.resolve('no-es-un-jwt')],
    [
      'sin firma',
      async () => {
        const [, payload] = (await sign()).split('.');
        const header = Buffer.from('{"alg":"none"}').toString('base64url');
        return `${header}.${payload}.`;
      },
    ],
    [
      'firmado con HMAC',
      () =>
        new SignJWT({})
          .setProtectedHeader({ alg: 'HS256', kid: 'clave-1' })
          .setIssuer(ISSUER)
          .setAudience(ACCESS.audience)
          .setExpirationTime('5m')
          .sign(new TextEncoder().encode('x'.repeat(32))),
    ],
  ])('rechaza un token %s', async (_caso, token) => {
    const res = await gateway.inject({
      method: 'GET',
      url: '/api/tools',
      headers: { host: PUBLIC_HOSTNAME, 'cf-access-jwt-assertion': await token() },
    });
    expect(res.statusCode).toBe(401);
    expect(res.json().code).toBe('ACCESS_TOKEN_INVALID');
  });

  it('no acepta el JWT de la cookie: solo la cabecera', async () => {
    const res = await gateway.inject({
      method: 'GET',
      url: '/api/tools',
      headers: { host: PUBLIC_HOSTNAME, cookie: `CF_Authorization=${await sign()}` },
    });
    expect(res.statusCode).toBe(401);
  });

  it.each(['cf-connecting-ip', 'cf-ray', 'cf-visitor'])(
    'exige el JWT si llega %s aunque el túnel reescriba Host',
    async (header) => {
      const res = await gateway.inject({
        method: 'GET',
        url: '/api/tools',
        headers: { host: LOCAL, [header]: 'valor' },
      });
      expect(res.statusCode).toBe(401);
    },
  );

  it('responde 503 si no consigue las claves', async () => {
    const failing = await build({
      accessKeys: () => Promise.reject(new errors.JWKSTimeout()),
    });
    const res = await failing.inject({
      method: 'GET',
      url: '/api/tools',
      headers: await published(),
    });
    expect(res.statusCode).toBe(503);
    expect(res.json().code).toBe('ACCESS_KEYS_UNAVAILABLE');
    await failing.close();
  });

  it('no escribe el token en los logs', async () => {
    const logs: string[] = [];
    const logged = await build({
      logger: { level: 'debug', stream: { write: (message) => logs.push(message) } },
    });
    const token = await sign({ expiresIn: -60 });
    await logged.inject({
      method: 'GET',
      url: '/api/tools',
      headers: { host: PUBLIC_HOSTNAME, 'cf-access-jwt-assertion': token },
    });
    expect(logs.join('')).not.toContain(token.split('.')[2]);
    await logged.close();
  });

  it.each([
    '/internal/repos/octo-ejemplo/demo',
    '/%69nternal/repos/octo-ejemplo/demo',
    '/api/mcp/manifest',
    '/api/%6Dcp/manifest',
    '/api/mcp/manifest?x=1',
  ])('no ofrece %s por el dominio publicado, ni con sesión', async (url) => {
    const res = await gateway.inject({
      method: 'GET',
      url,
      headers: await published({ 'x-atalaya-client': 'mcp', 'x-atalaya-internal-token': TOKEN }),
    });
    expect(res.statusCode).toBe(404);
    // El 404 es el del control de acceso, no el de la ruta al no encontrar algo.
    expect(res.json()).toEqual({ code: 'NOT_FOUND', message: 'Ruta inexistente.' });
  });

  it('ofrece por el dominio publicado la lista de la página de Claude, con sesión', async () => {
    const service = await startMcpService();
    const withTools = await build({
      internalToken: SERVICE_TOKEN,
      tools: [{ id: 'pr_reviewer', baseUrl: service.baseUrl }],
    });
    const headers = await published();

    const res = await withTools.inject({ method: 'GET', url: '/api/claude/manifest', headers });
    expect(res.statusCode).toBe(200);
    expect(res.json().groups[0].toolId).toBe('pr_reviewer');

    const anonymous = await withTools.inject({
      method: 'GET',
      url: '/api/claude/manifest',
      headers: { host: PUBLIC_HOSTNAME },
    });
    expect(anonymous.statusCode).toBe(401);
    await withTools.close();
    await service.app.close();
  });

  it('acepta cambios desde el origen publicado o sin Origin', async () => {
    const cases: Record<string, string>[] = [{ origin: PUBLIC_ORIGIN }, {}];
    for (const extra of cases) {
      const res = await gateway.inject({
        method: 'DELETE',
        url: '/api/repos/999',
        headers: await published(extra),
      });
      // Llega a la ruta, que no encuentra el repositorio.
      expect(res.statusCode).toBe(404);
      expect(res.json().code).toBe('REPO_NOT_FOUND');
    }
  });

  it.each(['https://sitio-malo.example', 'null', 'http://127.0.0.1:5173'])(
    'rechaza cambios con Origin %s',
    async (origin) => {
      for (const method of ['POST', 'PUT', 'DELETE'] as const) {
        const res = await gateway.inject({
          method,
          url: '/api/tools/pr_reviewer/algo',
          headers: await published({ origin }),
        });
        expect(res.statusCode).toBe(403);
        expect(res.json().code).toBe('ORIGIN_NOT_ALLOWED');
      }
    },
  );

  it('suma solo el origen publicado al CORS', async () => {
    const allowed = await gateway.inject({
      method: 'GET',
      url: '/api/tools',
      headers: await published({ origin: PUBLIC_ORIGIN }),
    });
    expect(allowed.headers['access-control-allow-origin']).toBe(PUBLIC_ORIGIN);
    const foreign = await gateway.inject({
      method: 'GET',
      url: '/api/tools',
      headers: await published({ origin: 'https://sitio-malo.example' }),
    });
    expect(foreign.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('no cambia nada para los pedidos locales', async () => {
    const tools = await gateway.inject({
      method: 'GET',
      url: '/api/tools',
      headers: { host: LOCAL },
    });
    expect(tools.statusCode).toBe(200);
    const mcp = await gateway.inject({
      method: 'GET',
      url: '/api/mcp/manifest',
      headers: { host: LOCAL, 'x-atalaya-client': 'mcp' },
    });
    expect(mcp.statusCode).toBe(200);
    const internal = await gateway.inject({
      method: 'GET',
      url: '/internal/repos/octo-ejemplo/demo',
      headers: { host: LOCAL, 'x-atalaya-internal-token': TOKEN },
    });
    // Llega a la ruta, que no tiene ese repositorio.
    expect(internal.json().code).toBe('REPO_NOT_REGISTERED');
  });

  it('un Host ajeno sigue rechazado aunque traiga un JWT válido', async () => {
    const res = await gateway.inject({
      method: 'GET',
      url: '/api/tools',
      headers: await published({ host: 'sitio-malo.example' }),
    });
    expect(res.statusCode).toBe(403);
    expect(res.json().code).toBe('HOST_NOT_ALLOWED');
  });
});

describe('sin Access configurado', () => {
  let gateway: FastifyInstance;

  beforeEach(async () => {
    gateway = await build({ access: null });
  });
  afterEach(() => gateway.close());

  it('rechaza el dominio publicado aunque traiga un token', async () => {
    const res = await gateway.inject({
      method: 'GET',
      url: '/api/tools',
      headers: await published(),
    });
    expect(res.statusCode).toBe(403);
  });

  it('rechaza un pedido con cabeceras de Cloudflare y Host local', async () => {
    const res = await gateway.inject({
      method: 'GET',
      url: '/api/tools',
      headers: { host: LOCAL, 'cf-ray': 'valor' },
    });
    expect(res.statusCode).toBe(403);
    expect(res.json().code).toBe('ACCESS_NOT_CONFIGURED');
  });

  it('no suma el origen publicado al CORS', async () => {
    const res = await gateway.inject({
      method: 'GET',
      url: '/api/tools',
      headers: { host: LOCAL, origin: PUBLIC_ORIGIN },
    });
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
  });
});
