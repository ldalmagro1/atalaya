import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { allowedHosts, buildApp } from './app.js';
import { createTestDb } from './test-db.js';

const TOKEN = 'tok-' + 'f0e1d2c3'.repeat(5);

describe('cabecera Host (DNS rebinding)', () => {
  let gateway: FastifyInstance;

  beforeEach(async () => {
    gateway = await buildApp({
      db: createTestDb(),
      internalToken: TOKEN,
      tools: [],
      allowedHosts: allowedHosts(3001),
      logger: { level: 'silent' },
    });
  });
  afterEach(() => gateway.close());

  it.each(['127.0.0.1:3001', 'localhost:3001', 'LOCALHOST:3001', '127.0.0.1:5173'])(
    'acepta %s',
    async (host) => {
      const res = await gateway.inject({ method: 'GET', url: '/api/tools', headers: { host } });
      expect(res.statusCode).toBe(200);
    },
  );

  it.each(['sitio-malo.example:3001', '127.0.0.1:9999', 'localhost', ''])(
    'rechaza «%s» con { code, message }',
    async (host) => {
      const res = await gateway.inject({ method: 'GET', url: '/api/tools', headers: { host } });
      expect(res.statusCode).toBe(403);
      expect(res.json()).toEqual({ code: 'HOST_NOT_ALLOWED', message: 'Host no permitido.' });
    },
  );

  it('rechaza también las rutas con efectos y las internas', async () => {
    const host = 'sitio-malo.example:3001';
    for (const [method, url] of [
      ['DELETE', '/api/repos/1'],
      ['POST', '/api/repos/1/github/check'],
      ['GET', '/internal/health'],
    ] as const) {
      const res = await gateway.inject({ method, url, headers: { host } });
      expect(res.statusCode).toBe(403);
    }
  });
});
