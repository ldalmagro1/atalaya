import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { api, apiDelete, apiPost, apiPut, ApiRequestError } from './client';

function mockFetch(impl: () => Promise<Response>) {
  const fn = vi.fn(impl);
  vi.stubGlobal('fetch', fn);
  return fn;
}

const json = (body: unknown, status = 200) =>
  Promise.resolve(
    new Response(JSON.stringify(body), {
      status,
      headers: { 'content-type': 'application/json' },
    }),
  );

afterEach(() => vi.unstubAllGlobals());

describe('api client', () => {
  it('pide solo rutas relativas /api (nunca otro puerto)', async () => {
    const fetchMock = mockFetch(() =>
      json({ ok: true, tools: [], githubConfigured: false, jiraConfigured: false }),
    );
    await api.health();
    const url = String((fetchMock.mock.calls as unknown[][])[0]?.[0]);
    expect(url).toBe('/api/health');
  });

  it('devuelve la salud validada', async () => {
    mockFetch(() =>
      json({
        ok: false,
        tools: [{ id: 'pr_reviewer', ok: false, version: null }],
        githubConfigured: false,
        jiraConfigured: false,
      }),
    );
    await expect(api.health()).resolves.toEqual({
      ok: false,
      tools: [{ id: 'pr_reviewer', ok: false, version: null }],
      githubConfigured: false,
      jiraConfigured: false,
    });
  });

  it('traduce un error { code, message } del gateway', async () => {
    mockFetch(() => json({ code: 'TOOL_NOT_FOUND', message: 'No existe' }, 404));
    const error = await api.tools().catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiRequestError);
    expect(error).toMatchObject({ code: 'TOOL_NOT_FOUND', message: 'No existe', status: 404 });
  });

  it('usa HTTP_ERROR si el error no tiene la forma esperada', async () => {
    mockFetch(() => Promise.resolve(new Response('boom', { status: 502 })));
    await expect(api.health()).rejects.toMatchObject({ code: 'HTTP_ERROR', status: 502 });
  });

  it('rechaza una respuesta con forma inválida', async () => {
    mockFetch(() => json({ nada: true }));
    await expect(api.health()).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
  });

  it('informa NETWORK_ERROR si el gateway está apagado', async () => {
    mockFetch(() => Promise.reject(new TypeError('Failed to fetch')));
    await expect(api.health()).rejects.toMatchObject({ code: 'NETWORK_ERROR', status: 0 });
  });

  it('POST y PUT envían JSON y validan la respuesta', async () => {
    const schema = z.object({ id: z.number() });
    const fetchMock = mockFetch(() => json({ id: 1 }));
    await expect(apiPost('/x', schema, { a: 1 })).resolves.toEqual({ id: 1 });
    await expect(apiPut('/x', schema, { a: 2 })).resolves.toEqual({ id: 1 });
    const inits = (fetchMock.mock.calls as unknown as [string, RequestInit][]).map((c) => c[1]);
    expect(inits).toMatchObject([
      { method: 'POST', body: '{"a":1}', headers: { 'content-type': 'application/json' } },
      { method: 'PUT', body: '{"a":2}', headers: { 'content-type': 'application/json' } },
    ]);
    mockFetch(() => json({ id: 'no' }));
    await expect(apiPost('/x', schema)).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
  });

  it('DELETE admite un 204 sin cuerpo y traduce los errores', async () => {
    mockFetch(() => Promise.resolve(new Response(null, { status: 204 })));
    await expect(apiDelete('/repos/1')).resolves.toBeUndefined();
    mockFetch(() => json({ code: 'REPO_NOT_FOUND', message: 'No existe' }, 404));
    await expect(apiDelete('/repos/1')).rejects.toMatchObject({
      code: 'REPO_NOT_FOUND',
      status: 404,
    });
  });

  it('expone resetAt en un límite de uso', async () => {
    const resetAt = '2027-01-15T08:00:00.000Z';
    mockFetch(() => json({ code: 'GITHUB_RATE_LIMIT', message: 'm', resetAt }, 429));
    await expect(api.checkGitHub(1)).rejects.toMatchObject({ resetAt });
  });
});
