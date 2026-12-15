import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { apiError, fakeGateway, fakeRepo, jsonResponse, renderApp } from '../test-gateway';
import { ConnectClaudeHint } from './ConnectClaudeHint';

afterEach(() => vi.unstubAllGlobals());

describe('pregunta de cómo conectar Claude', () => {
  const hint = () =>
    render(
      <MemoryRouter>
        <ConnectClaudeHint linkClassName="enlace" />
      </MemoryRouter>,
    );

  it('no aparece si Claude ya está conectado', async () => {
    const fetchMock = fakeGateway({
      'GET /api/claude/status': () => jsonResponse({ connected: true }),
    });
    hint();
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    await waitFor(() => expect(screen.queryByText(/Todavía no registraste/)).toBeNull());
    expect(screen.queryByRole('link', { name: 'Conectar con Claude' })).toBeNull();
  });

  it('aparece, con el enlace a /claude, si no está conectado', async () => {
    fakeGateway({ 'GET /api/claude/status': () => jsonResponse({ connected: false }) });
    hint();
    const link = await screen.findByRole('link', { name: 'Conectar con Claude' });
    expect(link.getAttribute('href')).toBe('/claude');
  });

  it('si no se puede consultar el estado, se muestra igual', async () => {
    fakeGateway({ 'GET /api/claude/status': () => apiError(500, 'INTERNAL') });
    hint();
    expect(await screen.findByRole('link', { name: 'Conectar con Claude' })).toBeTruthy();
  });

  it('no aparece mientras se consulta', () => {
    fakeGateway({
      'GET /api/claude/status': () => new Promise<Response>(() => undefined) as never,
    });
    hint();
    expect(screen.queryByText(/Todavía no registraste/)).toBeNull();
  });
});

describe('rama por defecto del repositorio', () => {
  const withBranch = (repoRoutes: Record<string, () => Response> = {}) => {
    const repo = {
      ...fakeRepo(),
      config: { ...fakeRepo().config, github: { defaultBranch: 'main' } },
    };
    return fakeGateway({
      'GET /api/repos/1': () => jsonResponse(repo),
      'GET /api/repos/1/branches': () =>
        jsonResponse({ branches: ['develop', 'main', 'release/1.2'], truncated: false }),
      'PUT /api/repos/1/config': () => jsonResponse(repo),
      ...repoRoutes,
    });
  };
  const trigger = () => screen.findByRole('button', { name: /Rama por defecto/ });

  it('ofrece las ramas de origin y guarda la que se elige', async () => {
    const fetchMock = withBranch();
    renderApp('/repos/1');
    await userEvent.click(await trigger());
    const options = screen.getAllByRole('option').map((option) => option.textContent);
    expect(options).toEqual(['develop', 'main', 'release/1.2']);
    await userEvent.click(screen.getByRole('option', { name: 'develop' }));

    await waitFor(() => {
      const put = fetchMock.mock.calls.find(([, init]) => init?.method === 'PUT');
      expect(put?.[0]).toBe('/api/repos/1/config');
      expect(JSON.parse(String(put?.[1]?.body)).github.defaultBranch).toBe('develop');
    });
  });

  it('si la guardada ya no está en origin, igual figura en la lista', async () => {
    withBranch({
      'GET /api/repos/1/branches': () => jsonResponse({ branches: ['develop'], truncated: false }),
    });
    renderApp('/repos/1');
    await userEvent.click(await trigger());
    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual([
      'main',
      'develop',
    ]);
  });

  it('con un error al guardar lo avisa', async () => {
    withBranch({ 'PUT /api/repos/1/config': () => apiError(500, 'INTERNAL') });
    renderApp('/repos/1');
    await userEvent.click(await trigger());
    await userEvent.click(screen.getByRole('option', { name: 'develop' }));
    expect(await screen.findByText(/No se pudo guardar la rama/)).toBeTruthy();
  });

  it('si no se pueden leer las ramas, muestra solo la rama guardada', async () => {
    withBranch({ 'GET /api/repos/1/branches': () => apiError(503, 'GITHUB_NOT_CONFIGURED') });
    renderApp('/repos/1');
    expect(await screen.findByText('main')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Rama por defecto/ })).toBeNull();
  });
});
