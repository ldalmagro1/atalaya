import { describe, expect, it } from 'vitest';
import { createGatewayClient } from './gateway-client.js';

const client = (status: number, body: unknown) =>
  createGatewayClient({
    baseUrl: 'http://127.0.0.1:3001',
    internalToken: 't'.repeat(32),
    fetchFn: async () => new Response(JSON.stringify(body), { status }),
  });

describe('getJiraCredentials', () => {
  const credentials = {
    accessToken: 'token-de-ejemplo',
    siteUrl: 'https://ejemplo.atlassian.net',
    apiBaseUrl: 'https://api.atlassian.com/ex/jira/abc',
    expiresAt: '2026-12-13T16:00:00.000Z',
  };

  it('devuelve la conexión que guarda el gateway', async () => {
    await expect(client(200, credentials).getJiraCredentials()).resolves.toMatchObject({
      accessToken: 'token-de-ejemplo',
    });
  });

  it('sin conexión devuelve null', async () => {
    const none = client(404, { code: 'JIRA_NOT_CONNECTED', message: 'sin conexión' });
    await expect(none.getJiraCredentials()).resolves.toBeNull();
  });

  it('una conexión caída se informa tal cual', async () => {
    const down = client(502, { code: 'JIRA_UNAVAILABLE', message: 'Atlassian no responde' });
    await expect(down.getJiraCredentials()).rejects.toMatchObject({ code: 'JIRA_UNAVAILABLE' });
  });

  it.each([
    [200, { otra: 'cosa' }],
    [500, { code: 'OTRO', message: 'x' }],
  ])('una respuesta inesperada (%i) es un gateway no disponible', async (status, body) => {
    await expect(client(status, body).getJiraCredentials()).rejects.toMatchObject({
      code: 'GATEWAY_UNAVAILABLE',
    });
  });
});
