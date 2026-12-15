import { screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fakeGateway, fakeRepo, jsonResponse, renderApp, toolsBody } from '../test-gateway';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const enabled = { enabled: true, settings: {} };
const tools = {
  tools: [
    ...toolsBody.tools,
    {
      id: 'trace_matrix',
      name: 'Matriz de trazabilidad',
      description: 'Cruza User Stories, código y pruebas.',
      version: '0.0.0',
      defaultSettings: {},
    },
  ],
};

function gateway(health = true) {
  fakeGateway({
    'GET /api/tools': () => jsonResponse(tools),
    'GET /api/repos': () => jsonResponse({ repos: [fakeRepo()] }),
    'GET /api/repos/1': () =>
      jsonResponse({
        ...fakeRepo(),
        toolsResolved: { pr_reviewer: enabled, trace_matrix: enabled },
      }),
    'GET /api/health': () =>
      jsonResponse({
        ok: health,
        githubConfigured: true,
        jiraConfigured: true,
        tools: [
          { id: 'pr_reviewer', ok: true, version: '0.0.0' },
          { id: 'trace_matrix', ok: health, version: health ? '0.0.0' : null },
        ],
      }),
  });
}

describe('herramientas ocultas en producción', () => {
  it('la barra de herramientas no lista la matriz', async () => {
    vi.stubEnv('DEV', false);
    gateway();
    renderApp('/repos/1');
    const nav = within(await screen.findByRole('navigation', { name: 'Herramientas' }));
    expect(nav.getByText('Revisor de PR')).toBeTruthy();
    expect(nav.queryByText('Matriz de trazabilidad')).toBeNull();
  });

  it('el aviso de herramientas caídas no la nombra', async () => {
    vi.stubEnv('DEV', false);
    gateway(false);
    renderApp('/');
    // Espera a que la salud esté leída: en desarrollo el mismo aviso sí la nombra.
    await screen.findByRole('link', { name: 'Atalaya' });
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(screen.queryByText(/trace_matrix/)).toBeNull();
  });

  it('la configuración del repositorio no muestra su sección', async () => {
    vi.stubEnv('DEV', false);
    gateway();
    renderApp('/repos/1/settings');
    expect((await screen.findAllByText('Revisor de PR')).length).toBeGreaterThan(0);
    expect(screen.queryByText('Matriz de trazabilidad')).toBeNull();
  });
});

describe('herramientas ocultas: en desarrollo se ven', () => {
  it('la barra, el aviso y la configuración', async () => {
    vi.stubEnv('DEV', true);
    gateway(false);
    const home = renderApp('/');
    expect(await screen.findByText(/trace_matrix/)).toBeTruthy();
    home.unmount();

    const repo = renderApp('/repos/1');
    const nav = within(await screen.findByRole('navigation', { name: 'Herramientas' }));
    expect(nav.getByText('Matriz de trazabilidad')).toBeTruthy();
    repo.unmount();

    renderApp('/repos/1/settings');
    expect((await screen.findAllByText('Matriz de trazabilidad')).length).toBeGreaterThan(0);
  });
});
