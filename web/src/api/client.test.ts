import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { api, apiDelete, apiPost, apiPut, ApiRequestError, onSessionExpired } from './client';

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

describe('sesión de Access', () => {
  const html = (status: number) =>
    new Response('<!doctype html><title>Login</title>', {
      status,
      headers: { 'content-type': 'text/html; charset=utf-8' },
    });

  /** `Response` no deja construir los estados que solo produce el navegador. */
  const withProps = (response: Response, props: Record<string, unknown>) => {
    for (const [name, value] of Object.entries(props)) {
      Object.defineProperty(response, name, { value });
    }
    return response;
  };

  it.each([
    [
      'una redirección oculta',
      () => withProps(new Response(null), { type: 'opaqueredirect', status: 0, ok: false }),
    ],
    ['una respuesta redirigida', () => withProps(html(200), { redirected: true })],
    ['un 302', () => new Response(null, { status: 302 })],
    ['HTML con 200', () => html(200)],
    ['HTML con 401', () => html(401)],
    ['HTML con 403', () => html(403)],
    ['un 200 sin content-type', () => new Response(null, { status: 200 })],
    [
      'un 401 del gateway sin token',
      () =>
        new Response('{"code":"ACCESS_TOKEN_REQUIRED","message":"m"}', {
          status: 401,
          headers: { 'content-type': 'application/json' },
        }),
    ],
    [
      'un 401 del gateway con token inválido',
      () =>
        new Response('{"code":"ACCESS_TOKEN_INVALID","message":"m"}', {
          status: 401,
          headers: { 'content-type': 'application/json' },
        }),
    ],
  ])('lanza SESSION_EXPIRED y avisa ante %s', async (_caso, response) => {
    const listener = vi.fn();
    const unsubscribe = onSessionExpired(listener);
    mockFetch(async () => response());
    await expect(api.health()).rejects.toMatchObject({ code: 'SESSION_EXPIRED' });
    await expect(apiDelete('/repos/1')).rejects.toMatchObject({ code: 'SESSION_EXPIRED' });
    expect(listener).toHaveBeenCalledTimes(2);
    unsubscribe();
  });

  it.each([
    ['otro 401', () => json({ code: 'OTRO', message: 'm' }, 401), 'OTRO'],
    [
      'un 403 del gateway',
      () => json({ code: 'ORIGIN_NOT_ALLOWED', message: 'm' }, 403),
      'ORIGIN_NOT_ALLOWED',
    ],
    [
      'un 503 sin claves',
      () => json({ code: 'ACCESS_KEYS_UNAVAILABLE', message: 'm' }, 503),
      'ACCESS_KEYS_UNAVAILABLE',
    ],
    ['el HTML de un túnel caído', () => Promise.resolve(html(502)), 'HTTP_ERROR'],
  ])('no confunde %s con una sesión vencida', async (_caso, response, code) => {
    const listener = vi.fn();
    const unsubscribe = onSessionExpired(listener);
    mockFetch(response);
    await expect(api.health()).rejects.toMatchObject({ code });
    expect(listener).not.toHaveBeenCalled();
    unsubscribe();
  });

  it('no sigue redirecciones y se identifica como pedido de la app', async () => {
    const fetchMock = mockFetch(() => Promise.resolve(new Response(null, { status: 204 })));
    await apiDelete('/repos/1');
    const init = (fetchMock.mock.calls as unknown as [string, RequestInit][])[0]?.[1];
    expect(init).toMatchObject({
      redirect: 'manual',
      headers: { 'x-requested-with': 'XMLHttpRequest' },
    });
  });

  it('deja de avisar a quien se dio de baja', async () => {
    const listener = vi.fn();
    onSessionExpired(listener)();
    mockFetch(() => Promise.resolve(html(200)));
    await expect(api.health()).rejects.toMatchObject({ code: 'SESSION_EXPIRED' });
    expect(listener).not.toHaveBeenCalled();
  });
});
