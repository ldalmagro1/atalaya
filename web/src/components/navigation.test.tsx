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
    expect(await tools().findByText('Revisor de PR')).toBeTruthy();
    const item = await tools().findByTitle('Revisor de PR: disponible');
    // Sin punto de estado: solo el nombre y el texto para lectores de pantalla.
    expect(item.querySelector('[aria-hidden="true"]')).toBeNull();
    expect(tools().queryByRole('link')).toBeNull();
  });

  it('un módulo sin navPath tampoco es enlace', async () => {
    webTools.push({ toolId: 'pr_reviewer' });
    fakeGateway();
    renderApp();
    await tools().findByText('Revisor de PR');
    expect(tools().queryByRole('link')).toBeNull();
  });

  it.each([
    ['panel', '/tools/pr_reviewer/panel'],
    ['', '/tools/pr_reviewer/'],
  ])('con navPath «%s» enlaza a %s', async (navPath, href) => {
    webTools.push({ toolId: 'pr_reviewer', navPath });
    fakeGateway();
    renderApp();
    const link = await tools().findByRole('link', { name: /Revisor de PR/ });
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
    expect(screen.getByText('No se pudo cargar la lista.')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Atalaya' }).getAttribute('href')).toBe('/');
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
    expect(await tools().findByText('Revisor de PR')).toBeTruthy();
  });
});

describe('navegación: desplegable de repositorios', () => {
  const withRepos = () =>
    fakeGateway({ 'GET /api/repos': () => jsonResponse({ repos: [fakeRepo()] }) });

  const repoLink = () => screen.findByRole('link', { name: 'octo-ejemplo/demo' });

  it('empieza cerrado y al abrirlo lista solo los repos guardados', async () => {
    withRepos();
    renderApp('/no-existe');
    expect(reposButton().getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('link', { name: 'octo-ejemplo/demo' })).toBeNull();
    await userEvent.click(reposButton());
    expect(reposButton().getAttribute('aria-expanded')).toBe('true');
    expect((await repoLink()).getAttribute('href')).toBe('/repos/1');
    const menu = screen.getByRole('navigation', { name: 'Repositorios' });
    expect(within(menu).getAllByRole('link')).toHaveLength(1);
  });

  it('sin repos solo muestra un mensaje', async () => {
    fakeGateway();
    renderApp('/no-existe');
    await userEvent.click(reposButton());
    expect(await screen.findByText('No se guardó ningún repositorio.')).toBeTruthy();
    const menu = screen.getByRole('navigation', { name: 'Repositorios' });
    expect(within(menu).queryByRole('link')).toBeNull();
  });

  it('se cierra con Escape y devuelve el foco al botón', async () => {
    withRepos();
    renderApp('/no-existe');
    await userEvent.click(reposButton());
    await repoLink();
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
    withRepos();
    renderApp('/no-existe');
    await userEvent.click(reposButton());
    await repoLink();
    await userEvent.tab();
    expect(reposButton().getAttribute('aria-expanded')).toBe('true');
    await userEvent.tab();
    expect(reposButton().getAttribute('aria-expanded')).toBe('false');
  });

  it('se cierra al elegir un repo', async () => {
    withRepos();
    renderApp('/no-existe');
    await userEvent.click(reposButton());
    await userEvent.click(await repoLink());
    expect(reposButton().getAttribute('aria-expanded')).toBe('false');
    expect(screen.getByTestId('location').textContent).toBe('/repos/1');
  });
});
