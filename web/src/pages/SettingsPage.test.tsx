import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fakeGateway, healthyBody, jsonResponse, renderApp } from '../test-gateway';

afterEach(() => vi.unstubAllGlobals());

const review = () => userEvent.click(screen.getByRole('button', { name: 'Revisar estado' }));

describe('Configuración', () => {
  it('se abre desde el botón de la barra', async () => {
    fakeGateway();
    renderApp();
    await userEvent.click(screen.getByRole('link', { name: 'Configuración' }));
    expect(screen.getByRole('heading', { name: 'Configuración' })).toBeTruthy();
    expect(screen.getByTestId('location').textContent).toBe('/configuracion');
  });

  it('muestra el estado solo al pedirlo y lo vuelve a consultar', async () => {
    const fetchMock = fakeGateway();
    renderApp('/configuracion');
    const healthCalls = () => fetchMock.mock.calls.filter(([url]) => url === '/api/health').length;
    expect(screen.queryByText('Todas las herramientas responden.')).toBeNull();
    const before = healthCalls();
    await review();
    expect(await screen.findByText('Todas las herramientas responden.')).toBeTruthy();
    expect(healthCalls()).toBe(before + 1);
  });

  it('avisa de la configuración faltante, con Jira como dato', async () => {
    fakeGateway({
      'GET /api/health': () =>
        jsonResponse({ ...healthyBody, githubConfigured: false, jiraConfigured: false }),
    });
    renderApp('/configuracion');
    await review();
    const github = await screen.findByText('Falta configurar GitHub.');
    expect(github.closest('[role]')?.getAttribute('role')).toBe('alert');
    const jira = screen.getByText(/Jira no está configurado/).closest('[role]');
    expect(jira?.getAttribute('role')).toBe('status');
    expect(jira?.className).toContain('bg-secondary-100');
  });

  it('no avisa de configuración cuando está completa', async () => {
    fakeGateway();
    renderApp('/configuracion');
    await review();
    await screen.findByText('Todas las herramientas responden.');
    expect(screen.queryByText('Falta configurar GitHub.')).toBeNull();
    expect(screen.queryByText(/Jira no está configurado/)).toBeNull();
  });
});
