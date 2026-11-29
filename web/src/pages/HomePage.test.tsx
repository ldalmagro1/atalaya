import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  apiError,
  fakeGateway,
  fakeRepo,
  healthyBody,
  jsonResponse,
  renderApp,
} from '../test-gateway';

afterEach(() => vi.unstubAllGlobals());

const input = () => screen.getByRole('textbox', { name: 'Repositorio de GitHub' });

async function addRepo(value: string) {
  await userEvent.type(input(), value);
  await userEvent.click(screen.getByRole('button', { name: 'Agregar repositorio' }));
}

/** Texto que la interfaz asocia al campo mediante `aria-describedby`. */
const fieldError = () =>
  document.getElementById(input().getAttribute('aria-describedby') ?? '')?.textContent;

describe('Inicio: repositorios', () => {
  it('lista los repos guardados con su fecha de alta y un enlace', async () => {
    fakeGateway({
      'GET /api/repos': () => jsonResponse({ repos: [fakeRepo(1), fakeRepo(2, 'otro')] }),
    });
    renderApp();
    const main = within(screen.getByRole('main'));
    const link = await main.findByRole('link', { name: 'octo-ejemplo/demo' });
    expect(link.getAttribute('href')).toBe('/repos/1');
    expect(main.getByRole('link', { name: 'octo-ejemplo/otro' })).toBeTruthy();
    expect(main.getAllByText('Agregado el 15 de marzo de 2026')).toHaveLength(2);
  });

  it('sin repos muestra el estado vacío', async () => {
    fakeGateway();
    renderApp();
    expect(await screen.findByText('Todavía no hay repositorios')).toBeTruthy();
  });

  it('si la lista falla, lo informa y permite volver a cargar', async () => {
    let fail = true;
    fakeGateway({
      'GET /api/repos': () =>
        fail ? apiError(500, 'INVALID_STORED_CONFIG') : jsonResponse({ repos: [fakeRepo()] }),
    });
    renderApp();
    await screen.findByText('No se pudieron cargar los repositorios');
    fail = false;
    await userEvent.click(screen.getByRole('button', { name: 'Volver a cargar' }));
    expect(
      await within(screen.getByRole('main')).findByRole('link', { name: 'octo-ejemplo/demo' }),
    ).toBeTruthy();
  });

  it('da de alta un repo, limpia el campo y lo muestra', async () => {
    const saved: unknown[] = [];
    fakeGateway({
      'GET /api/repos': () => jsonResponse({ repos: saved.length ? [fakeRepo()] : [] }),
      'POST /api/repos': (body) => {
        saved.push(body);
        return jsonResponse(fakeRepo(), 201);
      },
    });
    renderApp();
    await screen.findByText('Todavía no hay repositorios');
    await addRepo('  octo-ejemplo/demo ');
    expect(
      await within(screen.getByRole('main')).findByRole('link', { name: 'octo-ejemplo/demo' }),
    ).toBeTruthy();
    expect(saved).toEqual([{ owner: 'octo-ejemplo', name: 'demo' }]);
    expect((input() as HTMLInputElement).value).toBe('');
  });

  it.each([
    [400, 'VALIDATION_ERROR', 'Escribe el repositorio como owner/nombre'],
    [409, 'REPO_EXISTS', 'Ese repositorio ya está agregado.'],
    [404, 'REPO_NOT_FOUND_OR_NO_ACCESS', 'no existe en GitHub o el token no tiene acceso'],
    [503, 'GITHUB_NOT_CONFIGURED', 'Falta configurar el token de GitHub en el `.env`.'],
    [502, 'GITHUB_AUTH', 'GitHub rechazó el token'],
  ])('muestra el error %i %s junto al campo', async (status, code, text) => {
    fakeGateway({ 'POST /api/repos': () => apiError(status, code) });
    renderApp();
    await addRepo('octo-ejemplo/demo');
    await screen.findByText((content) => content.includes(text));
    expect(fieldError()).toContain(text);
    expect(input().getAttribute('aria-invalid')).toBe('true');
    expect((input() as HTMLInputElement).value).toBe('octo-ejemplo/demo');
  });

  it('muestra la hora de reinicio del límite de uso', async () => {
    fakeGateway({
      'POST /api/repos': () =>
        apiError(429, 'GITHUB_RATE_LIMIT', { resetAt: '2027-01-15T08:00:00.000Z' }),
    });
    renderApp();
    await addRepo('octo-ejemplo/demo');
    await screen.findByText(/Se reinicia el 15 de enero a las \d{2}:\d{2}/);
  });

  it.each(['demo', 'octo/', '/demo', 'a/b/c'])(
    'no envía «%s», que no es owner/nombre',
    async (value) => {
      const fetchMock = fakeGateway();
      renderApp();
      await addRepo(value);
      expect(fieldError()).toContain('owner/nombre');
      expect(fetchMock.mock.calls.some(([, init]) => init?.method === 'POST')).toBe(false);
    },
  );
});

describe('Inicio: avisos', () => {
  it('muestra el usuario de GitHub si el token es válido', async () => {
    fakeGateway();
    renderApp();
    expect(await screen.findByText('persona-ejemplo')).toBeTruthy();
  });

  it.each([
    ['falta', { configured: false, valid: false, login: null }, 'No hay un token de GitHub'],
    ['es inválido', { configured: true, valid: false, login: null }, 'es inválido, venció'],
  ])('avisa si el token de GitHub %s', async (_caso, status, text) => {
    fakeGateway({ 'GET /api/github/status': () => jsonResponse(status) });
    renderApp();
    await screen.findByText((content) => content.includes(text));
  });

  it('informa si no se pudo comprobar el token', async () => {
    fakeGateway({ 'GET /api/github/status': () => apiError(502, 'GITHUB_UNAVAILABLE') });
    renderApp();
    await screen.findByText(/No se pudo comprobar el token de GitHub/);
  });

  it('avisa en HealthBanner de la configuración faltante, con Jira como dato', async () => {
    fakeGateway({
      'GET /api/health': () =>
        jsonResponse({ ...healthyBody, githubConfigured: false, jiraConfigured: false }),
    });
    renderApp();
    const github = await screen.findByText('Falta configurar GitHub.');
    expect(github.closest('[role]')?.getAttribute('role')).toBe('alert');
    const jira = screen.getByText(/Jira no está configurado/).closest('[role]');
    expect(jira?.getAttribute('role')).toBe('status');
    expect(jira?.className).toContain('bg-slate-100');
  });

  it('no avisa de configuración cuando está completa', async () => {
    fakeGateway();
    renderApp();
    await screen.findByText('Todas las herramientas responden.');
    expect(screen.queryByText('Falta configurar GitHub.')).toBeNull();
    expect(screen.queryByText(/Jira no está configurado/)).toBeNull();
  });
});
