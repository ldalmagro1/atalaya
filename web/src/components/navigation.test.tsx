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
const findTools = async () =>
  within(await screen.findByRole('navigation', { name: 'Herramientas' }));
const noTools = () => screen.queryByRole('navigation', { name: 'Herramientas' });
const reposButton = () =>
  within(screen.getAllByRole('banner')[0]!).getByRole('button', {
    name: /Cambiar de repositorio|Repositorios/,
  });

const enabled = { enabled: true, settings: {} };
const disabled = { enabled: false, settings: {} };

/** Gateway con el repo 1 y la configuración de sus herramientas. */
const withRepo = (toolsResolved: object, extra: Parameters<typeof fakeGateway>[0] = {}) =>
  fakeGateway({
    'GET /api/repos': () => jsonResponse({ repos: [fakeRepo()] }),
    'GET /api/repos/1': () => jsonResponse({ ...fakeRepo(), toolsResolved }),
    ...extra,
  });

describe('navegación: herramientas', () => {
  it('en el inicio no hay desplegable ni herramientas', async () => {
    withRepo({ pr_reviewer: enabled });
    renderApp('/');
    await screen.findByRole('link', { name: 'octo-ejemplo/demo' });
    expect(screen.queryByRole('button', { name: /Repositorios/ })).toBeNull();
    expect(screen.queryByRole('navigation', { name: 'Repositorios' })).toBeNull();
    expect(noTools()).toBeNull();
  });

  it.each(['/repos/nuevo', '/configuracion', '/no-existe'])(
    'sin un repo elegido (%s) la barra no muestra herramientas',
    async (path) => {
      withRepo({ pr_reviewer: enabled });
      renderApp(path);
      await userEvent.click(reposButton());
      const menu = within(screen.getByRole('navigation', { name: 'Repositorios' }));
      await menu.findByRole('link', { name: 'octo-ejemplo/demo' });
      expect(noTools()).toBeNull();
      expect(screen.queryByText('Revisor de PR')).toBeNull();
    },
  );

  it('con un repo, una herramienta habilitada se abre en su página', async () => {
    withRepo({ pr_reviewer: enabled });
    renderApp('/repos/1');
    const link = await (await findTools()).findByRole('link', { name: 'Revisor de PR' });
    expect(link.getAttribute('href')).toBe('/repos/1?tool=pr_reviewer');
    await userEvent.click(link);
    expect(screen.getByTestId('location').textContent).toBe('/repos/1?tool=pr_reviewer');
    expect(screen.getByText(/todavía no tiene pantallas/)).toBeTruthy();
    expect(tools().getByRole('link', { name: 'Revisor de PR' }).getAttribute('aria-current')).toBe(
      'page',
    );
  });

  it.each([
    ['no habilitada', { pr_reviewer: disabled }],
    ['sin configuración', {}],
    ['sin respuesta', { pr_reviewer: { ...enabled, unavailable: true } }],
  ])('una herramienta %s se ve apagada y no se puede abrir', async (_caso, resolved) => {
    withRepo(resolved);
    renderApp('/repos/1?tool=pr_reviewer');
    const nav = await findTools();
    const name = await nav.findByText('Revisor de PR');
    expect(name.getAttribute('aria-disabled')).toBe('true');
    expect(nav.queryByRole('link')).toBeNull();
    expect(screen.queryByText(/todavía no tiene pantallas/)).toBeNull();
  });

  it('suma desde la salud las herramientas caídas que /api/tools omite', async () => {
    withRepo(
      { pr_reviewer: enabled, caida: enabled },
      {
        'GET /api/tools': () => jsonResponse(toolsBody),
        'GET /api/health': () =>
          jsonResponse({
            ...healthyBody,
            ok: false,
            tools: [...healthyBody.tools, { id: 'caida', ok: false, version: null }],
          }),
      },
    );
    renderApp('/repos/1');
    const down = await (await findTools()).findByText('caida');
    expect(down.getAttribute('title')).toBe('caida: sin respuesta');
  });

  it('sin toolsResolved no se puede abrir ninguna', async () => {
    fakeGateway({ 'GET /api/repos/1': () => jsonResponse(fakeRepo()) });
    renderApp('/repos/1');
    const nav = await findTools();
    expect((await nav.findByText('Revisor de PR')).getAttribute('aria-disabled')).toBe('true');
  });

  it('no se rompe si el gateway no responde', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new TypeError('Failed to fetch'))),
    );
    renderApp('/repos/1');
    expect(await screen.findByText('No se pudo cargar el repositorio')).toBeTruthy();
    expect(noTools()).toBeNull();
    await userEvent.click(reposButton());
    expect(screen.getByText('No se pudo cargar la lista.')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Atalaya' }).getAttribute('href')).toBe('/');
  });

  it('«Reintentar» recupera la plataforma cuando el gateway vuelve', async () => {
    let down = true;
    const reply = (body: unknown) => () =>
      down ? new Response('', { status: 502 }) : jsonResponse(body);
    fakeGateway({
      'GET /api/health': reply(healthyBody),
      'GET /api/repos': reply({ repos: [fakeRepo()] }),
    });
    renderApp();
    await screen.findByText('El gateway no responde.');
    down = false;
    await userEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(
      await within(screen.getByRole('main')).findByRole('link', { name: 'octo-ejemplo/demo' }),
    ).toBeTruthy();
  });
});

describe('navegación: desplegable de repositorios', () => {
  const withRepos = () =>
    fakeGateway({
      'GET /api/repos': () => jsonResponse({ repos: [fakeRepo()] }),
      'GET /api/repos/1': () => jsonResponse(fakeRepo()),
    });

  const repoLink = () => screen.findByRole('link', { name: 'octo-ejemplo/demo' });

  it('empieza cerrado y al abrirlo lista solo los repos guardados', async () => {
    withRepos();
    renderApp('/no-existe');
    expect(reposButton().textContent).toContain('Repositorios');
    expect(reposButton().getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('link', { name: 'octo-ejemplo/demo' })).toBeNull();
    await userEvent.click(reposButton());
    expect(reposButton().getAttribute('aria-expanded')).toBe('true');
    expect((await repoLink()).getAttribute('href')).toBe('/repos/1');
    const menu = screen.getByRole('navigation', { name: 'Repositorios' });
    expect(within(menu).getAllByRole('link')).toHaveLength(1);
  });

  it('al elegir un repo el botón toma su nombre, y en el inicio desaparece', async () => {
    withRepos();
    renderApp('/no-existe');
    await userEvent.click(reposButton());
    await userEvent.click(await repoLink());
    expect(reposButton().getAttribute('aria-expanded')).toBe('false');
    expect(screen.getByTestId('location').textContent).toBe('/repos/1');
    // El nombre es un enlace al repo y la flecha, el botón de la lista.
    const header = within(screen.getAllByRole('banner')[0]!);
    expect(header.getByRole('link', { name: 'demo' }).getAttribute('href')).toBe('/repos/1');
    expect(reposButton().textContent).toBe('▾');
    await userEvent.click(screen.getByRole('link', { name: 'Atalaya' }));
    expect(
      screen.queryByRole('button', { name: /Cambiar de repositorio|Repositorios/ }),
    ).toBeNull();
    expect(screen.queryByRole('link', { name: 'demo' })).toBeNull();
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
});
