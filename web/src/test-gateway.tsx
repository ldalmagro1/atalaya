import { render } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { vi } from 'vitest';
import { defaultRepoConfig, type Repo } from '@atalaya/contracts';
import { App } from './App';
import { ThemeProvider } from './theme/ThemeProvider';

/** Gateway falso para los tests de la web: sin red y con datos inventados. */

export const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

export const apiError = (status: number, code: string, extra: Record<string, string> = {}) =>
  jsonResponse({ code, message: `mensaje del gateway: ${code}`, ...extra }, status);

export const fakeRepo = (id = 1, name = 'demo'): Repo => ({
  id,
  owner: 'octo-ejemplo',
  name,
  config: defaultRepoConfig(),
  createdAt: '2026-03-15 12:00:00',
  updatedAt: '2026-03-15 12:00:00',
});

export const healthyBody = {
  ok: true,
  tools: [{ id: 'pr_reviewer', ok: true, version: '0.0.0' }],
  githubConfigured: true,
  jiraConfigured: true,
};

export const toolsBody = {
  tools: [
    {
      id: 'pr_reviewer',
      name: 'Revisor de PR',
      description: 'Revisa pull requests.',
      version: '0.0.0',
      defaultSettings: {},
    },
  ],
};

/** Instalación solo local, con la hora de actualización por defecto. */
export const localInstance = { accessEnabled: false, publicHostname: null, updateTime: '04:00' };

type Handler = (body: unknown) => Response | Promise<Response>;

/** Reemplaza `fetch`. Las claves son `MÉTODO /ruta`; lo que no esté definido responde 404. */
export function fakeGateway(routes: Record<string, Handler> = {}) {
  const all: Record<string, Handler> = {
    'GET /api/health': () => jsonResponse(healthyBody),
    'GET /api/tools': () => jsonResponse(toolsBody),
    'GET /api/system/instance': () => jsonResponse(localInstance),
    'GET /api/repos': () => jsonResponse({ repos: [] }),
    'GET /api/github/status': () =>
      jsonResponse({ configured: true, valid: true, login: 'persona-ejemplo' }),
    ...routes,
  };
  const fetchMock = vi.fn(async (url: string, init: RequestInit = {}) => {
    const handler = all[`${init.method ?? 'GET'} ${url}`];
    const body: unknown = typeof init.body === 'string' ? JSON.parse(init.body) : undefined;
    return handler ? handler(body) : apiError(404, 'NOT_FOUND');
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

function LocationProbe() {
  const { pathname, search } = useLocation();
  return <output data-testid="location">{`${pathname}${search}`}</output>;
}

/** Monta la app completa en `path`. */
export function renderApp(path = '/') {
  return render(
    <ThemeProvider>
      <MemoryRouter initialEntries={[path]}>
        <App />
        <LocationProbe />
      </MemoryRouter>
    </ThemeProvider>,
  );
}
