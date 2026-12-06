import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ToolManifest } from '@atalaya/contracts';
import { buildApp } from './app.js';
import { testDb } from './test-db.js';

const TOKEN = 'token-de-prueba-super-secreto-1234567890';
const HEADER = { 'x-atalaya-internal-token': TOKEN };

describe('servicio pr_reviewer', () => {
  let app: FastifyInstance;

  beforeEach(() => {
    app = buildApp({
      internalToken: TOKEN,
      logger: { level: 'silent' },
      gateway: { getRepo: () => Promise.reject(new Error('no se usa en estos tests')) },
      repoProvider: null,
      db: testDb(),
      maxFileChars: 30_000,
      warnInputChars: 300_000,
      webBaseUrl: 'http://127.0.0.1:5173',
    });
  });
  afterEach(async () => {
    await app.close();
  });

  const validate = async (settings: object) =>
    (
      await app.inject({
        method: 'POST',
        url: '/internal/settings/validate',
        headers: HEADER,
        payload: { settings },
      })
    ).json<unknown>();

  it('publica un manifiesto válido, sin settings propios', async () => {
    const res = await app.inject({ method: 'GET', url: '/internal/manifest', headers: HEADER });
    const manifest = ToolManifest.parse(res.json());
    expect(manifest.id).toBe('pr_reviewer');
    expect(manifest.defaultSettings).toEqual({});
  });

  it('solo admite settings vacíos: el contexto es del repositorio', async () => {
    expect(await validate({})).toEqual({ ok: true, settings: {} });
    expect(await validate({ contextMd: 'x' })).toMatchObject({
      ok: false,
      errors: [{ path: 'contextMd' }],
    });
  });
});
