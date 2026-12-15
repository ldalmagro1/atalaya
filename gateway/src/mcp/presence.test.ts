import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MCP_CLIENT_HEADER, MCP_CLIENT_VALUE, claudeStatusSchema } from '@atalaya/contracts';
import { buildApp } from '../app.js';
import { createTestDb } from '../test-db.js';
import { startHeartbeat } from './mcp-server.js';
import { McpPresence } from './presence.js';

describe('McpPresence', () => {
  it('no está conectado hasta el primer aviso y vence con el tiempo', () => {
    let now = 1_000;
    const presence = new McpPresence(90_000, () => now);
    expect(presence.connected()).toBe(false);
    presence.touch();
    expect(presence.connected()).toBe(true);
    now += 89_999;
    expect(presence.connected()).toBe(true);
    now += 1;
    expect(presence.connected()).toBe(false);
    presence.touch();
    expect(presence.connected()).toBe(true);
  });
});

describe('GET /api/claude/status', () => {
  let app: Awaited<ReturnType<typeof buildApp>>;

  beforeEach(async () => {
    app = await buildApp({
      db: createTestDb(),
      internalToken: 'tok-' + 'a1b2c3d4'.repeat(5),
      tools: [],
      logger: { level: 'silent' },
    });
  });
  afterEach(() => app.close());

  const status = async () =>
    claudeStatusSchema.parse((await app.inject({ url: '/api/claude/status' })).json());

  it('pasa a conectado cuando el proceso MCP avisa', async () => {
    expect(await status()).toEqual({ connected: false });
    const ping = await app.inject({
      method: 'POST',
      url: '/api/mcp/ping',
      headers: { [MCP_CLIENT_HEADER]: MCP_CLIENT_VALUE },
    });
    expect(ping.statusCode).toBe(204);
    expect(await status()).toEqual({ connected: true });
  });

  it('un aviso sin el encabezado del cliente MCP se rechaza y no cuenta', async () => {
    const ping = await app.inject({ method: 'POST', url: '/api/mcp/ping' });
    expect(ping.statusCode).toBe(403);
    expect(await status()).toEqual({ connected: false });
  });
});

describe('startHeartbeat', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('avisa al arrancar y cada intervalo, con el encabezado del cliente, hasta que se detiene', () => {
    const fetchFn = vi.fn().mockResolvedValue(new Response(null, { status: 204 }));
    const stop = startHeartbeat({
      gatewayUrl: 'http://127.0.0.1:3001/',
      fetchFn,
      intervalMs: 30_000,
    });
    expect(fetchFn).toHaveBeenCalledTimes(1);
    const [url, init] = fetchFn.mock.calls[0]!;
    expect(url).toBe('http://127.0.0.1:3001/api/mcp/ping');
    expect(init).toMatchObject({ method: 'POST', headers: { 'X-Atalaya-Client': 'mcp' } });
    vi.advanceTimersByTime(60_000);
    expect(fetchFn).toHaveBeenCalledTimes(3);
    stop();
    vi.advanceTimersByTime(60_000);
    expect(fetchFn).toHaveBeenCalledTimes(3);
  });

  it('un gateway caído no rompe el aviso', () => {
    const fetchFn = vi.fn().mockRejectedValue(new Error('caído'));
    const stop = startHeartbeat({ fetchFn, intervalMs: 1_000 });
    expect(() => vi.advanceTimersByTime(3_000)).not.toThrow();
    stop();
  });
});
