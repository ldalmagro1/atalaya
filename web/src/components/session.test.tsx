import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { api } from '../api/client';
import { apiError, fakeGateway, jsonResponse, renderApp } from '../test-gateway';
import { LogoutLink } from './LogoutLink';
import { SessionNotice } from './SessionNotice';

afterEach(() => vi.unstubAllGlobals());

const PUBLIC_HOSTNAME = 'atalaya.ejemplo.test';
const logout = () => screen.queryByRole('link', { name: 'Cerrar sesión' });

describe('cerrar sesión', () => {
  it('en el dominio publicado enlaza al cierre de sesión de Access', () => {
    render(<LogoutLink publicHostname={PUBLIC_HOSTNAME} hostname={PUBLIC_HOSTNAME} />);
    expect(logout()?.getAttribute('href')).toBe('/cdn-cgi/access/logout');
  });

  it.each(['127.0.0.1', 'localhost', `otro.${PUBLIC_HOSTNAME}`])('no aparece en %s', (hostname) => {
    render(<LogoutLink publicHostname={PUBLIC_HOSTNAME} hostname={hostname} />);
    expect(logout()).toBeNull();
  });

  it('sin acceso público configurado no aparece ni en un dominio cualquiera', () => {
    render(<LogoutLink publicHostname={null} hostname={PUBLIC_HOSTNAME} />);
    expect(logout()).toBeNull();
  });

  it('aparece en la barra de la app cuando el gateway informa el dominio de esta página', async () => {
    vi.stubGlobal('location', { ...window.location, hostname: PUBLIC_HOSTNAME });
    fakeGateway({
      'GET /api/system/instance': () =>
        jsonResponse({ accessEnabled: true, publicHostname: PUBLIC_HOSTNAME, updateTime: '04:00' }),
    });
    renderApp('/');
    expect(await screen.findByRole('link', { name: 'Cerrar sesión' })).toBeTruthy();
  });

  it('no aparece en la barra de la app en local', async () => {
    fakeGateway();
    renderApp('/');
    await screen.findByRole('link', { name: 'Configuración' });
    expect(logout()).toBeNull();
  });
});

describe('sesión vencida', () => {
  it('muestra el aviso cuando un pedido la detecta y recarga con el botón', async () => {
    fakeGateway({ 'GET /api/health': () => apiError(401, 'ACCESS_TOKEN_INVALID') });
    const onReload = vi.fn();
    render(<SessionNotice onReload={onReload} />);
    expect(screen.queryByText('Tu sesión venció')).toBeNull();

    await act(async () => {
      await api.health().catch(() => undefined);
    });
    expect(screen.getByRole('alert').textContent).toContain('Tu sesión venció');

    await userEvent.click(screen.getByRole('button', { name: 'Recargar' }));
    expect(onReload).toHaveBeenCalledOnce();
  });

  it('aparece en la app', async () => {
    fakeGateway({ 'GET /api/repos': () => apiError(401, 'ACCESS_TOKEN_REQUIRED') });
    renderApp('/');
    expect(await screen.findByRole('button', { name: 'Recargar' })).toBeTruthy();
  });
});
