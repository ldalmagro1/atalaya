import { describe, expect, it } from 'vitest';
import { defaultRepoConfig, JiraConfig, type RepoConfig } from '@atalaya/contracts';
import { createDelegatedTaskProvider, createTaskProvider } from './provider.js';

const API_URL = 'https://api.atlassian.com/ex/jira/nube-1';
const config: RepoConfig = {
  ...defaultRepoConfig(),
  jira: JiraConfig.parse({ projectKey: 'DEMO', boardId: '1' }),
};
const sprints = () =>
  new Response(JSON.stringify({ values: [{ id: 7, name: 'Sprint 7', state: 'active' }] }));

function delegated(tokens: string[], statuses: number[]) {
  const sent: string[] = [];
  const provider = createDelegatedTaskProvider({
    siteUrl: 'https://ejemplo.atlassian.net',
    apiUrl: API_URL,
    accessToken: async () => tokens.shift() ?? 'ultimo',
    maxPages: 1,
    fetchFn: async (url, init) => {
      expect(url.startsWith(API_URL)).toBe(true);
      sent.push((init.headers as Record<string, string>).Authorization!);
      const status = statuses.shift() ?? 200;
      return status === 200 ? sprints() : new Response('{}', { status });
    },
  });
  return { provider, sent };
}

describe('createDelegatedTaskProvider', () => {
  it('lee con el token que le entregan', async () => {
    const { provider, sent } = delegated(['uno'], []);
    await expect(provider.listSprints(config)).resolves.toMatchObject([{ id: '7' }]);
    expect(sent).toEqual(['Bearer uno']);
  });

  it('ante un 401 vuelve a pedirlo y reintenta', async () => {
    const { provider, sent } = delegated(['uno', 'dos'], [401]);
    await expect(provider.listSprints(config)).resolves.toHaveLength(1);
    expect(sent).toEqual(['Bearer uno', 'Bearer dos']);
  });

  it('si le dan el mismo token, pide reconectar', async () => {
    const { provider } = delegated(['uno', 'uno'], [401]);
    await expect(provider.listSprints(config)).rejects.toMatchObject({ code: 'JIRA_AUTH' });
  });

  it('no manda el token fuera de la API de Atlassian', () => {
    expect(() =>
      createDelegatedTaskProvider({
        siteUrl: 'https://ejemplo.atlassian.net',
        apiUrl: 'https://otro.test/ex/jira/nube-1',
        accessToken: async () => 'uno',
      }),
    ).toThrow('La conexión con Jira no es válida.');
  });

  it('createTaskProvider usa las credenciales propias', async () => {
    const provider = createTaskProvider({
      baseUrl: 'https://ejemplo.atlassian.net',
      email: 'demo@example.com',
      apiToken: 'valor-de-prueba',
      fetchFn: async () => sprints(),
    });
    await expect(provider.listSprints(config)).resolves.toHaveLength(1);
  });
});
