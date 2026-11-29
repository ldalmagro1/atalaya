import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  fakeGateway,
  fakeRepo,
  healthyBody,
  jsonResponse,
  renderApp,
  toolsBody,
} from '../test-gateway';
import { webTools } from '../tools/registry';

afterEach(() => {
  vi.unstubAllGlobals();
  webTools.splice(0);
});

const tools = () => within(screen.getByRole('navigation', { name: 'Herramientas' }));
const reposButton = () => screen.getByRole('button', { name: /Repositorios/ });

describe('navegación: herramientas', () => {
  it('lista cada herramienta con su estado, sin enlace si no tiene módulo web', async () => {
    fakeGateway();
    renderApp();
    expect(await tools().findByText('Revisor de PRs')).toBeTruthy();
    expect(await tools().findByTitle('Revisor de PRs: disponible')).toBeTruthy();
    expect(tools().queryByRole('link')).toBeNull();
  });

  it('un módulo sin navPath tampoco es enlace', async () => {
    webTools.push({ toolId: 'pr_reviewer' });
    fakeGateway();
    renderApp();
    await tools().findByText('Revisor de PRs');
    expect(tools().queryByRole('link')).toBeNull();
  });

  it.each([
    ['panel', '/tools/pr_reviewer/panel'],
    ['', '/tools/pr_reviewer/'],
  ])('con navPath «%s» enlaza a %s', async (navPath, href) => {
    webTools.push({ toolId: 'pr_reviewer', navPath });
    fakeGateway();
    renderApp();
    const link = await tools().findByRole('link', { name: /Revisor de PRs/ });
    expect(link.getAttribute('href')).toBe(href);
  });

  it('suma desde la salud las herramientas caídas que /api/tools omite', async () => {
    fakeGateway({
      'GET /api/tools': () => jsonResponse(toolsBody),
      'GET /api/health': () =>
        jsonResponse({
          ...healthyBody,
          ok: false,
          tools: [...healthyBody.tools, { id: 'caida', ok: false, version: null }],
        }),
    });
    renderApp();
    expect(await tools().findByTitle('caida: sin respuesta')).toBeTruthy();
    expect(tools().getByText('(sin respuesta)')).toBeTruthy();
  });

  it('sigue funcionando si el gateway no responde', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new TypeError('Failed to fetch'))),
    );
    renderApp();
    expect(await screen.findByText('El gateway no responde.')).toBeTruthy();
    expect(await tools().findByText('No disponibles')).toBeTruthy();
    await userEvent.click(reposButton());
    expect(screen.getByRole('link', { name: 'Inicio / agregar repositorio' })).toBeTruthy();
    expect(screen.getByText('No se pudo cargar la lista.')).toBeTruthy();
  });

  it('«Reintentar» actualiza también la navegación', async () => {
    let down = true;
    const reply = (body: unknown) => () =>
      down ? new Response('', { status: 502 }) : jsonResponse(body);
    fakeGateway({
      'GET /api/health': reply(healthyBody),
      'GET /api/tools': reply(toolsBody),
    });
    renderApp();
    await screen.findByText('El gateway no responde.');
    down = false;
    await userEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(await tools().findByText('Revisor de PRs')).toBeTruthy();
  });
});

describe('navegación: desplegable de repositorios', () => {
  const withRepos = () =>
    fakeGateway({ 'GET /api/repos': () => jsonResponse({ repos: [fakeRepo()] }) });

  it('empieza cerrado y lista el inicio y los repos al abrirlo', async () => {
    withRepos();
    renderApp('/no-existe');
    expect(reposButton().getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('link', { name: 'Inicio / agregar repositorio' })).toBeNull();
    await userEvent.click(reposButton());
    expect(reposButton().getAttribute('aria-expanded')).toBe('true');
    expect(await screen.findByRole('link', { name: 'octo-ejemplo/demo' })).toBeTruthy();
    expect(
      screen.getByRole('link', { name: 'Inicio / agregar repositorio' }).getAttribute('href'),
    ).toBe('/');
  });

  it('se cierra con Escape y devuelve el foco al botón', async () => {
    withRepos();
    renderApp('/no-existe');
    await userEvent.click(reposButton());
    await userEvent.tab();
    await userEvent.keyboard('{Escape}');
    expect(reposButton().getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(reposButton());
  });

  it('se cierra al hacer click fuera', async () => {
    withRepos();
    renderApp('/no-existe');
    await userEvent.click(reposButton());
    await userEvent.click(screen.getByRole('heading', { name: 'Página no encontrada' }));
    expect(reposButton().getAttribute('aria-expanded')).toBe('false');
  });

  it('se cierra cuando el foco sale con Tab', async () => {
    fakeGateway();
    renderApp('/no-existe');
    await userEvent.click(reposButton());
    await userEvent.tab();
    expect(reposButton().getAttribute('aria-expanded')).toBe('true');
    await userEvent.tab();
    expect(reposButton().getAttribute('aria-expanded')).toBe('false');
  });

  it('se cierra al elegir un destino', async () => {
    withRepos();
    renderApp('/no-existe');
    await userEvent.click(reposButton());
    await userEvent.click(screen.getByRole('link', { name: 'Inicio / agregar repositorio' }));
    expect(reposButton().getAttribute('aria-expanded')).toBe('false');
    expect(screen.getByTestId('location').textContent).toBe('/');
  });
});
