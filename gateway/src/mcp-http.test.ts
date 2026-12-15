import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { FastifyInstance } from 'fastify';
import { SignJWT, createLocalJWKSet, exportJWK, generateKeyPair } from 'jose';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { publicOrigin } from '@atalaya/contracts';
import { listenLocal } from '@atalaya/core';
import { buildApp, type BuildAppOptions } from './app.js';
import { startMcpService, TOKEN, type McpTestService } from './mcp-test-service.js';
import { createTestDb } from './test-db.js';

const PUBLIC_HOSTNAME = 'atalaya.ejemplo.test';
const PUBLIC_ORIGIN = publicOrigin(PUBLIC_HOSTNAME);
const ACCESS = {
  publicHostname: PUBLIC_HOSTNAME,
  teamDomain: 'equipo-falso.cloudflareaccess.com',
  audience: 'a'.repeat(64),
  mcpAudience: 'c'.repeat(64),
  allowedEmail: 'persona@ejemplo.test',
};

type PrivateKey = Awaited<ReturnType<typeof generateKeyPair>>['privateKey'];

let privateKey: PrivateKey;
let keys: NonNullable<BuildAppOptions['accessKeys']>;
let webDir: string;

beforeAll(async () => {
  const pair = await generateKeyPair('RS256');
  privateKey = pair.privateKey;
  const jwk = { ...(await exportJWK(pair.publicKey)), kid: 'clave-1', alg: 'RS256' };
  keys = createLocalJWKSet({ keys: [jwk] });
  webDir = mkdtempSync(join(tmpdir(), 'atalaya-mcp-'));
  writeFileSync(join(webDir, 'index.html'), '<!doctype html><title>Atalaya</title>');
});
afterAll(() => rmSync(webDir, { recursive: true, force: true }));

function sign(audience = ACCESS.mcpAudience, expiresIn = 300): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  // Solo el pase de Managed OAuth, el de `/mcp`, lleva la marca.
  const oauth = audience === ACCESS.mcpAudience ? { oauth: {} } : {};
  return new SignJWT({ email: ACCESS.allowedEmail, ...oauth })
    .setProtectedHeader({ alg: 'RS256', kid: 'clave-1' })
    .setIssuer(`https://${ACCESS.teamDomain}`)
    .setAudience(audience)
    .setIssuedAt(now - 600)
    .setExpirationTime(now + expiresIn)
    .sign(privateKey);
}

/** Cabeceras de un pedido que llega por el túnel; sin token, el que no inició sesión. */
const published = (token?: string): Record<string, string> => ({
  host: PUBLIC_HOSTNAME,
  ...(token ? { 'cf-access-jwt-assertion': token } : {}),
});

const initialize = {
  jsonrpc: '2.0',
  id: 1,
  method: 'initialize',
  params: {
    protocolVersion: '2025-06-18',
    capabilities: {},
    clientInfo: { name: 'prueba', version: '0.0.0' },
  },
};
const protocol = { accept: 'application/json, text/event-stream' };

describe('MCP por HTTP', () => {
  let service: McpTestService;
  let gateway: FastifyInstance;
  let logs: string[];

  function build(options: Partial<BuildAppOptions> = {}) {
    return buildApp({
      db: createTestDb(),
      internalToken: TOKEN,
      tools: [{ id: 'pr_reviewer', baseUrl: service.baseUrl }],
      healthTimeoutMs: 500,
      proxyTimeoutMs: 2000,
      access: ACCESS,
      accessKeys: keys,
      webDir,
      logger: { level: 'debug', stream: { write: (message) => logs.push(message) } },
      ...options,
    });
  }

  const post = (app: FastifyInstance, headers: Record<string, string>, url = '/mcp') =>
    app.inject({ method: 'POST', url, headers: { ...protocol, ...headers }, payload: initialize });

  beforeEach(async () => {
    logs = [];
    service = await startMcpService();
    gateway = await build();
  });

  afterEach(async () => {
    await gateway.close();
    await service.app.close();
  });

  it('con el JWT de su aplicación responde el protocolo en JSON, sin sesión ni CORS', async () => {
    const res = await post(gateway, { ...published(await sign()), origin: PUBLIC_ORIGIN });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toMatch(/^application\/json/);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.headers['mcp-session-id']).toBeUndefined();
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
    expect(res.json().result.serverInfo.name).toBe('atalaya');
  });

  it('un pedido con sesión válida cuenta como Claude conectado; uno rechazado, no', async () => {
    const status = async () =>
      (
        await gateway.inject({ url: '/api/claude/status', headers: { host: '127.0.0.1:3001' } })
      ).json().connected;
    expect(await status()).toBe(false);
    await post(gateway, { host: PUBLIC_HOSTNAME });
    expect(await status()).toBe(false);
    await post(gateway, published(await sign()));
    expect(await status()).toBe(true);
  });

  it.each([
    ['por el túnel', { host: PUBLIC_HOSTNAME }],
    ['local', { host: '127.0.0.1:3001' }],
  ])('sin JWT responde 401 a un pedido %s', async (_caso, headers) => {
    for (const url of ['/mcp', '/%6Dcp', '/mcp?x=1']) {
      const res = await post(gateway, headers, url);
      expect(res.statusCode, url).toBe(401);
      expect(res.json().code).toBe('ACCESS_TOKEN_REQUIRED');
    }
    expect(service.calls).toEqual([]);
  });

  it.each([
    ['de la aplicación de la web', () => sign(ACCESS.audience)],
    ['vencido', () => sign(ACCESS.mcpAudience, -60)],
    ['que no es un JWT', () => Promise.resolve('no-es-un-jwt')],
  ])('rechaza un token %s', async (_caso, token) => {
    const res = await post(gateway, published(await token()));
    expect(res.statusCode).toBe(401);
    expect(res.json().code).toBe('ACCESS_TOKEN_INVALID');
  });

  it('el token del MCP no sirve para la API ni para la web', async () => {
    const headers = published(await sign());
    for (const url of ['/api/tools', '/api/repos', '/', '/mcp/otra']) {
      const res = await gateway.inject({ method: 'GET', url, headers });
      expect(res.statusCode, url).toBe(401);
    }
  });

  it('no devuelve la web bajo /mcp/', async () => {
    const res = await gateway.inject({
      method: 'GET',
      url: '/mcp/otra',
      headers: published(await sign(ACCESS.audience)),
    });
    expect(res.statusCode).toBe(404);
  });

  it.each([
    ['sin ACCESS_MCP_AUD', { ...ACCESS, mcpAudience: null }],
    ['sin Access', null],
  ])('queda cerrado %s', async (_caso, access) => {
    const closed = await build({ access });
    for (const token of [await sign(), await sign(ACCESS.audience)]) {
      const res = await post(closed, published(token));
      expect(res.statusCode).toBe(403);
      expect(res.json().code).toBe('ACCESS_NOT_CONFIGURED');
    }
    await closed.close();
  });

  it('rechaza otro Origin aunque la sesión sea válida', async () => {
    const res = await post(gateway, {
      ...published(await sign()),
      origin: 'https://sitio-malo.example',
    });
    expect(res.statusCode).toBe(403);
    expect(res.json().code).toBe('ORIGIN_NOT_ALLOWED');
  });

  it.each(['GET', 'PUT', 'DELETE'] as const)('responde 405 a %s con sesión', async (method) => {
    const res = await gateway.inject({ method, url: '/mcp', headers: published(await sign()) });
    expect(res.statusCode).toBe(405);
    expect(res.headers.allow).toBe('POST');
  });

  it('no escribe el token en los logs', async () => {
    const token = await sign(ACCESS.mcpAudience, -60);
    await post(gateway, { ...published(token), authorization: `Bearer ${token}` });
    expect(logs.join('')).not.toContain(token.split('.')[2]);
  });

  describe('con un cliente MCP del SDK', () => {
    async function connect(app: FastifyInstance = gateway): Promise<Client> {
      await listenLocal(app, 0);
      const { port } = app.server.address() as AddressInfo;
      const client = new Client({ name: 'prueba', version: '0.0.0' });
      await client.connect(
        new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${port}/mcp`), {
          requestInit: { headers: { 'cf-access-jwt-assertion': await sign() } },
        }),
      );
      return client;
    }

    const textOf = (result: unknown): string =>
      (result as { content: { text: string }[] }).content[0]!.text;

    it('lista herramientas y prompts y llama a una de lectura', async () => {
      const client = await connect();
      const { tools } = await client.listTools();
      expect(tools.map((tool) => tool.name)).toEqual([
        'pr_reviewer_get_pr',
        'pr_reviewer_save_draft',
      ]);
      expect(tools[0]?.annotations?.readOnlyHint).toBe(true);
      const { prompts } = await client.listPrompts();
      expect(prompts.map((prompt) => prompt.name)).toEqual(['pr_reviewer_review']);

      const result = await client.callTool({
        name: 'pr_reviewer_get_pr',
        arguments: { text: 'hola' },
      });
      expect(result.isError).toBeFalsy();
      expect(textOf(result)).toBe('PR: hola');
      expect(service.calls).toEqual([{ name: 'get_pr', args: { text: 'hola' } }]);
      await client.close();
    });

    it('una herramienta inexistente o un servicio caído son un resultado de error', async () => {
      const client = await connect();
      const missing = await client.callTool({ name: 'pr_reviewer_nada', arguments: {} });
      expect(missing.isError).toBe(true);
      expect(textOf(missing)).toMatch(/no existe/);

      await service.app.close();
      const down = await client.callTool({ name: 'pr_reviewer_get_pr', arguments: {} });
      expect(down.isError).toBe(true);
      expect(logs.join('')).not.toContain(TOKEN);
      await client.close();
    });
  });
});
