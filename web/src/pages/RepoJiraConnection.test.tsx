import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { JiraConnection } from '@atalaya/contracts';
import {
  apiError,
  fakeGateway,
  fakeRepo,
  healthyBody,
  jsonResponse,
  renderApp,
} from '../test-gateway';

afterEach(() => {
  vi.unstubAllGlobals();
});

const site = {
  cloudId: 'nube-1',
  url: 'https://ejemplo.atlassian.net',
  name: 'ejemplo',
};
const base: JiraConnection = {
  mode: 'none',
  status: null,
  oauthAvailable: true,
  site: null,
  sites: [],
  scopes: [],
  expiresAt: null,
  writeScopesMissing: false,
};
const connected: JiraConnection = {
  ...base,
  mode: 'oauth',
  status: 'connected',
  site,
  scopes: ['read:jira-work'],
};

type Gateway = NonNullable<Parameters<typeof fakeGateway>[0]>;

function setup(initial: JiraConnection, path = '/repos/1/settings', routes: Gateway = {}) {
  const state = { connection: initial };
  const fetchMock = fakeGateway({
    'GET /api/health': () =>
      jsonResponse({ ...healthyBody, jiraConfigured: state.connection.mode !== 'none' }),
    'GET /api/repos/1': () => jsonResponse({ ...fakeRepo(), toolsResolved: {} }),
    'GET /api/jira/connection': () => jsonResponse(state.connection),
    'DELETE /api/jira/connection': () => {
      state.connection = base;
      return jsonResponse(state.connection);
    },
    'POST /api/jira/connection/site': () => {
      state.connection = connected;
      return jsonResponse(state.connection);
    },
    ...routes,
  });
  renderApp(path);
  return { state, fetchMock };
}

const jiraSection = async () => within(await screen.findByRole('region', { name: 'Jira' }));
const href = (element: HTMLElement) => element.getAttribute('href');
const START = '/api/jira/oauth/start?repo=1';

describe('cuenta de Atlassian', () => {
  it('sin conexión ofrece conectar en lugar de pedir variables', async () => {
    setup(base);
    const jira = await jiraSection();
    expect(href(await jira.findByRole('link', { name: 'Conectar con Jira' }))).toBe(START);
    expect(jira.queryByText('Falta configurar Jira.')).toBeNull();
    expect(jira.queryByRole('button', { name: 'Desconectar' })).toBeNull();
  });

  it('avisa que se usa el token de API', async () => {
    setup({ ...base, mode: 'api_token' });
    const jira = await jiraSection();
    expect(await jira.findByText(/Se está usando el token de API/)).toBeTruthy();
    expect(jira.getByRole('link', { name: 'Conectar con Jira' })).toBeTruthy();
  });

  it('sin app OAuth no ofrece conectar', async () => {
    setup({ ...base, oauthAvailable: false });
    const jira = await jiraSection();
    expect(await jira.findByText('Falta configurar Jira.')).toBeTruthy();
    expect(jira.queryByText('Cuenta de Atlassian')).toBeNull();
  });

  it('conectada muestra el sitio, sin la lista de permisos', async () => {
    setup(connected);
    const jira = await jiraSection();
    expect(await jira.findByText('Conectada')).toBeTruthy();
    expect(href(jira.getByRole('link', { name: 'ejemplo.atlassian.net' }))).toBe(site.url);
    expect(href(jira.getByRole('link', { name: 'Reconectar' }))).toBe(START);
    expect(jira.queryByText('read:jira-work')).toBeNull();
  });

  it('desconecta solo tras confirmar', async () => {
    const { fetchMock } = setup(connected);
    const jira = await jiraSection();
    await userEvent.click(await jira.findByRole('button', { name: 'Desconectar' }));
    const dialog = within(screen.getByRole('dialog'));
    await userEvent.click(dialog.getByRole('button', { name: 'Cancelar' }));
    expect(fetchMock.mock.calls.some(([, init]) => init?.method === 'DELETE')).toBe(false);

    await userEvent.click(jira.getByRole('button', { name: 'Desconectar' }));
    await userEvent.click(screen.getByRole('button', { name: 'Sí, desconectar' }));
    expect(await jira.findByRole('link', { name: 'Conectar con Jira' })).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('si desconectar falla lo dice en el diálogo', async () => {
    setup(connected, '/repos/1/settings', {
      'DELETE /api/jira/connection': () => apiError(500, 'INTERNAL_ERROR'),
    });
    const jira = await jiraSection();
    await userEvent.click(await jira.findByRole('button', { name: 'Desconectar' }));
    await userEvent.click(screen.getByRole('button', { name: 'Sí, desconectar' }));
    expect(await screen.findByText('No se pudo desconectar')).toBeTruthy();
  });

  it('needs_reconnect se muestra con cómo resolverlo', async () => {
    setup({ ...connected, status: 'needs_reconnect' });
    const jira = await jiraSection();
    expect(await jira.findByText('Hay que reconectar')).toBeTruthy();
    expect(jira.getByText(/Atlassian rechazó la conexión guardada/)).toBeTruthy();
    expect(href(jira.getByRole('link', { name: 'Reconectar' }))).toBe(START);
    expect(jira.getByRole('button', { name: 'Desconectar' })).toBeTruthy();
  });

  it('avisa que faltan permisos de escritura', async () => {
    setup({ ...connected, writeScopesMissing: true });
    const jira = await jiraSection();
    expect(await jira.findByText(/la conexión solo puede leer/)).toBeTruthy();
  });

  it('con varios sitios deja elegir uno', async () => {
    const { fetchMock } = setup({
      ...base,
      status: 'needs_site',
      sites: [
        site,
        { cloudId: 'nube-2', url: 'https://acme-equipo.atlassian.net', name: 'acme-equipo' },
      ],
    });
    const jira = await jiraSection();
    await userEvent.selectOptions(await jira.findByLabelText('Sitio de Jira'), 'nube-2');
    await userEvent.click(jira.getByRole('button', { name: 'Usar este sitio' }));
    expect(await jira.findByText('Conectada')).toBeTruthy();
    const post = fetchMock.mock.calls.find(([url]) => url === '/api/jira/connection/site');
    expect(JSON.parse(String(post?.[1]?.body))).toEqual({ cloudId: 'nube-2' });
  });

  it.each([
    ['ok', 'Jira quedó conectado.'],
    ['JIRA_OAUTH_DENIED', 'No se autorizó el acceso en Atlassian.'],
    ['OTRA_COSA', 'No se pudo conectar con Jira.'],
  ])('al volver con ?jira=%s lo informa y limpia la dirección', async (outcome, message) => {
    setup(connected, `/repos/1/settings?jira=${outcome}`);
    const jira = await jiraSection();
    expect(await jira.findByText(message)).toBeTruthy();
    await waitFor(() =>
      expect(screen.getByTestId('location').textContent).toBe('/repos/1/settings'),
    );
  });
});
