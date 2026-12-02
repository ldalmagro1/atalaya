import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fakeGateway, renderApp } from '../test-gateway';

afterEach(() => vi.unstubAllGlobals());

const section = (name: string) =>
  within(screen.getByRole('heading', { level: 2, name }).parentElement as HTMLElement);

describe('Configuración', () => {
  it('se abre desde el botón de la barra', async () => {
    fakeGateway();
    renderApp();
    await userEvent.click(screen.getByRole('link', { name: 'Configuración' }));
    expect(screen.getByRole('heading', { name: 'Configuración' })).toBeTruthy();
    expect(screen.getByTestId('location').textContent).toBe('/configuracion');
  });

  it('agrupa las conexiones y los chequeos', () => {
    fakeGateway();
    renderApp('/configuracion');
    expect(section('Conexiones').getByRole('link', { name: 'Conectar con Claude' })).toBeTruthy();
    const checks = section('Status Checks').getAllByRole('link', { name: 'Revisar estado' });
    expect(checks.map((link) => link.getAttribute('href'))).toEqual([
      '/configuracion/estado',
      '/configuracion/version',
    ]);
  });

  it.each([
    ['/configuracion/estado', 'Estado de la plataforma'],
    ['/configuracion/version', 'Versión instalada'],
    ['/claude', 'Conectar con Claude'],
  ])('desde %s se vuelve con la flecha', async (path, title) => {
    fakeGateway();
    renderApp(path);
    expect(screen.getByRole('heading', { level: 1, name: title })).toBeTruthy();
    const main = within(screen.getByRole('main'));
    await userEvent.click(main.getByRole('link', { name: 'Configuración' }));
    expect(screen.getByTestId('location').textContent).toBe('/configuracion');
  });
});
