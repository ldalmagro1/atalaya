import { describe, expect, it, vi } from 'vitest';
import { defaultRepoConfig, JiraConfig } from '@atalaya/contracts';
import { createJiraProvider, type JiraFetch } from './client.js';

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const config = {
  ...defaultRepoConfig(),
  jira: JiraConfig.parse({ projectKey: 'DEMO', doneStatuses: ['Publicada'] }),
};

const provider = (fetchFn: JiraFetch) =>
  createJiraProvider({
    baseUrl: 'https://ejemplo.atlassian.net',
    email: 'persona@ejemplo.test',
    apiToken: 'token-de-prueba',
    fetchFn,
  });

const user = (index: number, patch: Record<string, unknown> = {}) => ({
  accountId: `cuenta-${index}`,
  displayName: `Persona ${String(index).padStart(3, '0')}`,
  accountType: 'atlassian',
  active: true,
  ...patch,
});

describe('usuarios asignables', () => {
  it('lee todas las páginas, sin inactivos ni aplicaciones, y ordena por nombre', async () => {
    const first = Array.from({ length: 100 }, (_, index) => user(100 - index));
    const fetchFn = vi
      .fn<JiraFetch>()
      .mockResolvedValueOnce(json(200, first))
      .mockResolvedValueOnce(
        json(200, [user(101, { active: false }), user(102, { accountType: 'app' }), user(103)]),
      );
    const users = await provider(fetchFn).listAssignableUsers(config);
    expect(users).toHaveLength(101);
    expect(users[0]).toEqual({ id: 'cuenta-1', name: 'Persona 001' });
    expect(users.at(-1)).toEqual({ id: 'cuenta-103', name: 'Persona 103' });
    expect(fetchFn.mock.calls[1]![0]).toContain(
      '/rest/api/3/user/assignable/search?project=DEMO&startAt=100&maxResults=100',
    );
  });

  it('rechaza una respuesta con formato inesperado', async () => {
    const fetchFn = vi.fn<JiraFetch>().mockResolvedValue(json(200, { otra: 'cosa' }));
    await expect(provider(fetchFn).listAssignableUsers(config)).rejects.toMatchObject({
      code: 'JIRA_UNAVAILABLE',
    });
  });
});

describe('transiciones', () => {
  it('devuelve los estados de destino sin repetir, con su categoría', async () => {
    const to = (name: string, key: string) => ({ id: '1', to: { name, statusCategory: { key } } });
    const fetchFn = vi.fn<JiraFetch>().mockResolvedValue(
      json(200, {
        transitions: [
          to('En curso', 'indeterminate'),
          to('En curso', 'indeterminate'),
          to('Publicada', 'indeterminate'),
          { id: '9' },
        ],
      }),
    );
    await expect(provider(fetchFn).listTransitions(config, 'DEMO-1')).resolves.toEqual([
      { name: 'En curso', category: 'in_progress' },
      { name: 'Publicada', category: 'done' },
    ]);
  });

  it('no pide las de un issue de otro proyecto', async () => {
    const fetchFn = vi.fn<JiraFetch>();
    await expect(provider(fetchFn).listTransitions(config, 'OTRO-1')).rejects.toThrow();
    expect(fetchFn).not.toHaveBeenCalled();
  });
});
