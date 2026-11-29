import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StrictMode } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import { apiError, fakeGateway, fakeRepo, jsonResponse, renderApp } from '../test-gateway';
import { ThemeProvider } from '../theme/ThemeProvider';

afterEach(() => vi.unstubAllGlobals());

const input = () => screen.getByRole('textbox', { name: 'Repositorio de GitHub' });

async function addRepo(value: string) {
  await userEvent.type(input(), value);
  await userEvent.click(screen.getByRole('button', { name: 'Agregar repositorio' }));
}

/** Texto que la interfaz asocia al campo mediante `aria-describedby`. */
const fieldError = () =>
  document.getElementById(input().getAttribute('aria-describedby') ?? '')?.textContent;

const checkResult = {
  ok: true,
  repoFound: true,
  canReadPulls: true,
  canReadContents: true,
  canWritePulls: 'unverified',
  defaultBranch: 'main',
  message: 'Acceso verificado.',
};

describe('Agregar repositorio', () => {
  it('da de alta, limpia el campo y verifica el acceso una sola vez', async () => {
    const saved: unknown[] = [];
    const fetchMock = fakeGateway({
      'GET /api/repos': () => jsonResponse({ repos: saved.length ? [fakeRepo()] : [] }),
      'POST /api/repos': (body) => {
        saved.push(body);
        return jsonResponse(fakeRepo(), 201);
      },
      'POST /api/repos/1/github/check': () => jsonResponse(checkResult),
    });
    render(
      <StrictMode>
        <ThemeProvider>
          <MemoryRouter initialEntries={['/repos/nuevo']}>
            <App />
          </MemoryRouter>
        </ThemeProvider>
      </StrictMode>,
    );
    await addRepo('  octo-ejemplo/demo ');

    expect(await screen.findByText('Acceso verificado.')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Se agregó octo-ejemplo/demo' })).toBeTruthy();
    expect(within(screen.getByRole('main')).getByText('Leer pull requests')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Ir al repositorio' }).getAttribute('href')).toBe(
      '/repos/1',
    );
    expect(saved).toEqual([{ owner: 'octo-ejemplo', name: 'demo' }]);
    expect((input() as HTMLInputElement).value).toBe('');
    const checks = fetchMock.mock.calls.filter(([url]) => url.endsWith('/github/check'));
    expect(checks).toHaveLength(1);
    // El desplegable de la barra ya conoce el repo nuevo.
    await userEvent.click(screen.getByRole('button', { name: /Repositorios/ }));
    await waitFor(() =>
      expect(screen.getByRole('link', { name: 'octo-ejemplo/demo' })).toBeTruthy(),
    );
  });

  it('si la verificación falla, el repo queda agregado y se informa', async () => {
    fakeGateway({
      'POST /api/repos': () => jsonResponse(fakeRepo(), 201),
      'POST /api/repos/1/github/check': () => apiError(502, 'GITHUB_UNAVAILABLE'),
    });
    renderApp('/repos/nuevo');
    await addRepo('octo-ejemplo/demo');
    expect(await screen.findByText('No se pudo verificar el acceso')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Ir al repositorio' })).toBeTruthy();
  });

  it.each([
    [400, 'VALIDATION_ERROR', 'Escribe el repositorio como owner/nombre'],
    [409, 'REPO_EXISTS', 'Ese repositorio ya está agregado.'],
    [404, 'REPO_NOT_FOUND_OR_NO_ACCESS', 'no existe en GitHub o el token no tiene acceso'],
    [503, 'GITHUB_NOT_CONFIGURED', 'Falta configurar el token de GitHub en el `.env`.'],
    [502, 'GITHUB_AUTH', 'GitHub rechazó el token'],
  ])('muestra el error %i %s junto al campo', async (status, code, text) => {
    fakeGateway({ 'POST /api/repos': () => apiError(status, code) });
    renderApp('/repos/nuevo');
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
    renderApp('/repos/nuevo');
    await addRepo('octo-ejemplo/demo');
    await screen.findByText(/Se reinicia el 15 de enero a las \d{2}:\d{2}/);
  });

  it.each(['demo', 'octo/', '/demo', 'a/b/c'])(
    'no envía «%s», que no es owner/nombre',
    async (value) => {
      const fetchMock = fakeGateway();
      renderApp('/repos/nuevo');
      await addRepo(value);
      expect(fieldError()).toContain('owner/nombre');
      expect(fetchMock.mock.calls.some(([, init]) => init?.method === 'POST')).toBe(false);
    },
  );
});
