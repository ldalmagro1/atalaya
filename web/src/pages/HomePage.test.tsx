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

  it('ofrece agregar un repo en otra página, sin el formulario en el inicio', async () => {
    fakeGateway();
    renderApp();
    const link = await screen.findByRole('link', { name: 'Agregar repositorio' });
    expect(screen.queryByRole('textbox')).toBeNull();
    await userEvent.click(link);
    expect(screen.getByTestId('location').textContent).toBe('/repos/nuevo');
    expect(screen.getByRole('textbox', { name: 'Repositorio de GitHub' })).toBeTruthy();
  });
});

describe('Inicio: avisos', () => {
  it('muestra el usuario de GitHub si el token es válido', async () => {
    fakeGateway();
    renderApp();
    const login = await screen.findByText('persona-ejemplo');
    // Dato informativo: fijo en la esquina inferior derecha.
    expect(login.closest('p')?.className).toContain('fixed bottom-2 right-3');
  });

  it.each([
    ['falta', { configured: false, valid: false, login: null }, 'no se pueden agregar'],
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

  it('sin problemas no muestra el estado de la plataforma', async () => {
    fakeGateway({
      'GET /api/health': () => jsonResponse({ ...healthyBody, jiraConfigured: false }),
    });
    renderApp();
    await screen.findByText('persona-ejemplo');
    expect(screen.queryByText('Todas las herramientas responden.')).toBeNull();
    expect(screen.queryByText(/Comprobando el estado/)).toBeNull();
    expect(screen.queryByText(/Jira no está configurado/)).toBeNull();
  });

  it('sí avisa si falta GitHub o hay una herramienta caída', async () => {
    fakeGateway({
      'GET /api/health': () =>
        jsonResponse({
          ...healthyBody,
          ok: false,
          githubConfigured: false,
          tools: [{ id: 'pr_reviewer', ok: false, version: null }],
        }),
      'GET /api/github/status': () =>
        jsonResponse({ configured: false, valid: false, login: null }),
    });
    renderApp();
    expect(await screen.findByText('Herramientas que no responden:')).toBeTruthy();
    // Un solo aviso de GitHub, aunque la salud y el estado informen lo mismo.
    expect(await screen.findAllByText('Falta configurar GitHub.')).toHaveLength(1);
  });
});
