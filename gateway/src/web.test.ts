import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from './app.js';
import { createTestDb } from './test-db.js';

const TOKEN = 'a'.repeat(32);
const INDEX = '<!doctype html><title>Atalaya de prueba</title>';

let base: string;
let webDir: string;
beforeAll(() => {
  base = mkdtempSync(join(tmpdir(), 'atalaya-web-'));
  webDir = join(base, 'dist');
  mkdirSync(join(webDir, 'assets'), { recursive: true });
  writeFileSync(join(webDir, 'index.html'), INDEX);
  writeFileSync(join(webDir, 'assets', 'app-abc123.js'), 'console.log("app")');
  writeFileSync(join(base, 'secreto.txt'), 'contenido-fuera-de-la-web');
});
afterAll(() => rmSync(base, { recursive: true, force: true }));

const build = (dir: string | null) =>
  buildApp({
    db: createTestDb(),
    internalToken: TOKEN,
    tools: [],
    webDir: dir,
    logger: { level: 'silent' },
  });

describe('web compilada servida por el gateway', () => {
  let app: FastifyInstance;
  beforeEach(async () => {
    app = await build(webDir);
  });
  afterEach(() => app.close());

  const get = (url: string) => app.inject({ method: 'GET', url });

  it.each(['/', '/repos/nuevo', '/repos/7?tool=pr_reviewer', '/assets/no-existe.js', '/assets'])(
    '%s devuelve index.html',
    async (url) => {
      const res = await get(url);
      expect(res.statusCode).toBe(200);
      expect(res.headers['content-type']).toContain('text/html');
      expect(res.body).toBe(INDEX);
    },
  );

  it('index.html se revalida siempre y assets/ se guarda en caché', async () => {
    expect((await get('/')).headers['cache-control']).toBe('public, max-age=0');
    const asset = await get('/assets/app-abc123.js');
    expect(asset.statusCode).toBe(200);
    expect(asset.headers['content-type']).toContain('javascript');
    expect(asset.headers['cache-control']).toContain('immutable');
    expect(asset.body).toBe('console.log("app")');
  });

  it('responde HEAD', async () => {
    const res = await app.inject({ method: 'HEAD', url: '/repos/nuevo' });
    expect(res.statusCode).toBe(200);
  });

  it.each([
    '/api',
    '/api/',
    '/api/no-existe',
    '/API/no-existe',
    '//api/no-existe',
    '/%61pi/no-existe',
    '/internal/no-existe',
  ])('%s sigue siendo 404 JSON', async (url) => {
    const res = await get(url);
    expect(res.statusCode).toBe(404);
    expect(res.json()).toEqual({ code: 'NOT_FOUND', message: expect.any(String) });
  });

  it('no cambia las rutas de la API', async () => {
    const res = await get('/api/health');
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ tools: [] });
  });

  it('un POST fuera de la API es 404 JSON', async () => {
    const res = await app.inject({ method: 'POST', url: '/repos/nuevo' });
    expect(res.statusCode).toBe(404);
    expect(res.json()).toMatchObject({ code: 'NOT_FOUND' });
  });

  it.each([
    '/../secreto.txt',
    '/%2e%2e/secreto.txt',
    '/..%2fsecreto.txt',
    '/assets/..%2f..%2fsecreto.txt',
    '/..%5csecreto.txt',
    '/%00',
  ])('no sale de la carpeta de la web: %s', async (url) => {
    const res = await get(url);
    expect(res.body).not.toContain('contenido-fuera-de-la-web');
    expect(res.statusCode).toBeLessThan(500);
  });
});

describe('sin web compilada', () => {
  it('en desarrollo no sirve nada fuera de la API', async () => {
    const app = await build(null);
    const res = await app.inject({ method: 'GET', url: '/' });
    expect(res.statusCode).toBe(404);
    expect(res.json()).toMatchObject({ code: 'NOT_FOUND' });
    await app.close();
  });

  it('en producción falla al arrancar si falta index.html', async () => {
    await expect(build(join(base, 'no-existe'))).rejects.toThrow(/npm run build/);
  });
});
