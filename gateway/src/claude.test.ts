import Fastify, { type FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { claudeManifestSchema } from '@atalaya/contracts';
import { listenLocal } from '@atalaya/core';
import { buildApp } from './app.js';
import { startMcpService, TOKEN, type McpTestService } from './mcp-test-service.js';
import { createTestDb } from './test-db.js';

describe('GET /api/claude/manifest', () => {
  let service: McpTestService;
  let gateway: FastifyInstance;

  const gatewayFor = (...tools: { id: string; baseUrl: string }[]) =>
    buildApp({
      db: createTestDb(),
      internalToken: TOKEN,
      tools,
      healthTimeoutMs: 500,
      logger: { level: 'silent' },
    });

  beforeEach(async () => {
    service = await startMcpService();
    gateway = await gatewayFor({ id: 'pr_reviewer', baseUrl: service.baseUrl });
  });

  afterEach(async () => {
    await gateway.close();
    await service.app.close();
  });

  it('agrupa por herramienta, con el nombre prefijado y el acceso, sin pedir el encabezado MCP', async () => {
    const res = await gateway.inject({ method: 'GET', url: '/api/claude/manifest' });
    expect(res.statusCode).toBe(200);
    const body = claudeManifestSchema.parse(res.json());
    expect(body.groups).toEqual([
      {
        toolId: 'pr_reviewer',
        tools: [
          { name: 'pr_reviewer_get_pr', description: 'Lee un PR.', access: 'read' },
          { name: 'pr_reviewer_save_draft', description: 'Guarda un borrador.', access: 'draft' },
        ],
        prompts: [{ name: 'pr_reviewer_review', description: 'Instrucciones de revisión.' }],
      },
    ]);
  });

  it('no incluye el esquema de entrada ni el texto de los prompts', async () => {
    const res = await gateway.inject({ method: 'GET', url: '/api/claude/manifest' });
    expect(res.body).not.toContain('inputSchema');
    expect(res.body).not.toContain('Revisá el PR');
  });

  it('omite el servicio caído y sigue con una lista vacía', async () => {
    const down = await startMcpService();
    const { baseUrl } = down;
    await down.app.close();
    const g = await gatewayFor({ id: 'pr_reviewer', baseUrl });
    const res = await g.inject({ method: 'GET', url: '/api/claude/manifest' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ groups: [] });
    await g.close();
  });

  it('omite un servicio que no declara nada', async () => {
    const empty = Fastify();
    empty.get('/internal/mcp', async () => ({ tools: [], prompts: [] }));
    await listenLocal(empty, 0);
    const { port } = empty.server.address() as { port: number };
    const g = await gatewayFor({ id: 'vacio', baseUrl: `http://127.0.0.1:${port}` });
    const res = await g.inject({ method: 'GET', url: '/api/claude/manifest' });
    expect(res.json()).toEqual({ groups: [] });
    await g.close();
    await empty.close();
  });

  it('falla con un error claro si un servicio declara una herramienta write', async () => {
    const bad = Fastify();
    bad.get('/internal/mcp', async () => ({
      tools: [{ name: 'publish', description: 'p', inputSchema: {}, access: 'write' }],
      prompts: [],
    }));
    await listenLocal(bad, 0);
    const { port } = bad.server.address() as { port: number };
    const g = await gatewayFor({ id: 'malo', baseUrl: `http://127.0.0.1:${port}` });
    const res = await g.inject({ method: 'GET', url: '/api/claude/manifest' });
    expect(res.statusCode).toBe(500);
    expect(res.json()).toMatchObject({ code: 'MCP_INVALID_DECLARATION' });
    await g.close();
    await bad.close();
  });
});
