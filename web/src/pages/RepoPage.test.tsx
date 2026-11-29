import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { apiError, fakeGateway, fakeRepo, jsonResponse, renderApp } from '../test-gateway';
import { webTools } from '../tools/registry';
import type { RepoTabProps, WebToolModule } from '../tools/types';

afterEach(() => {
  vi.unstubAllGlobals();
  webTools.splice(0);
});

const detail = (extra: object = {}) => ({
  'GET /api/repos/1': () => jsonResponse({ ...fakeRepo(), ...extra }),
});

const testModule: WebToolModule = {
  toolId: 'herramienta_prueba',
  navPath: 'panel',
  routes: [{ path: 'panel', element: <p>página de la herramienta de prueba</p> }],
  repoTabs: [
    {
      id: 'primera',
      label: 'Primera',
      component: ({ repo }: RepoTabProps) => <p>pestaña primera de {repo.name}</p>,
    },
    { id: 'segunda', label: 'Segunda', component: () => <p>pestaña segunda</p> },
  ],
};

const location = () => screen.getByTestId('location').textContent;

describe('página de repositorio', () => {
  it('muestra el título, sin rama ni herramientas habilitadas todavía', async () => {
    fakeGateway(detail({ toolsResolved: {} }));
    renderApp('/repos/1');
    expect(await screen.findByRole('heading', { name: 'octo-ejemplo/demo' })).toBeTruthy();
    expect(screen.queryByText(/Rama por defecto/)).toBeNull();
    expect(screen.getByText(/No hay herramientas habilitadas/)).toBeTruthy();
    expect(screen.queryByRole('tab')).toBeNull();
  });

  it('funciona sin toolsResolved', async () => {
    fakeGateway(detail());
    renderApp('/repos/1');
    await screen.findByRole('heading', { name: 'octo-ejemplo/demo' });
    expect(screen.queryByText(/herramientas habilitadas/)).toBeNull();
  });

  it('fija los dos botones de GitHub juntos abajo a la derecha, sin borde', async () => {
    fakeGateway(detail({ toolsResolved: {} }));
    renderApp('/repos/1');
    const link = await screen.findByRole('link', { name: 'Ver en GitHub' });
    const button = screen.getByRole('button', { name: 'Verificar acceso a GitHub' });
    expect(link.getAttribute('href')).toBe('https://github.com/octo-ejemplo/demo');
    expect(link.parentElement).toBe(button.parentElement);
    expect(link.parentElement?.className).toContain('fixed bottom-2 right-3');
    for (const control of [link, button]) {
      expect(control.className).toContain('text-base');
      expect(control.className).not.toMatch(/\bborder\b/);
    }
  });

  it('al verificar el acceso vuelve a leer el repo y muestra la rama por defecto', async () => {
    let checked = false;
    fakeGateway({
      'GET /api/repos/1': () => {
        const repo = fakeRepo();
        if (checked) repo.config.github.defaultBranch = 'principal';
        return jsonResponse(repo);
      },
      'POST /api/repos/1/github/check': () => {
        checked = true;
        return jsonResponse({
          ok: true,
          repoFound: true,
          canReadPulls: true,
          canReadContents: true,
          canWritePulls: 'unverified',
          defaultBranch: 'principal',
          message: 'Acceso verificado.',
        });
      },
    });
    renderApp('/repos/1');
    await userEvent.click(await screen.findByRole('button', { name: 'Verificar acceso a GitHub' }));
    expect(await screen.findByText('principal')).toBeTruthy();
    // El resultado sigue a la vista después de releer el repo.
    expect(screen.getByText('Acceso verificado.')).toBeTruthy();
  });

  it.each(['/repos/abc', '/repos/0', '/repos/1.5', '/repos/99999999999999999999'])(
    'un id inválido (%s) da «Repositorio no encontrado»',
    async (path) => {
      const fetchMock = fakeGateway();
      renderApp(path);
      expect(
        await screen.findByRole('heading', { name: 'Repositorio no encontrado' }),
      ).toBeTruthy();
      expect(fetchMock.mock.calls.some(([url]) => url.startsWith('/api/repos/'))).toBe(false);
    },
  );

  it('un repo inexistente da «Repositorio no encontrado»', async () => {
    fakeGateway({ 'GET /api/repos/9': () => apiError(404, 'REPO_NOT_FOUND') });
    renderApp('/repos/9');
    expect(await screen.findByRole('heading', { name: 'Repositorio no encontrado' })).toBeTruthy();
  });

  it('otro error se informa y permite reintentar', async () => {
    fakeGateway({ 'GET /api/repos/1': () => apiError(500, 'INVALID_STORED_CONFIG') });
    renderApp('/repos/1');
    expect(await screen.findByText('No se pudo cargar el repositorio')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Reintentar' })).toBeTruthy();
  });

  it('al elegir otro repo en el desplegable cambia el contenido', async () => {
    fakeGateway({
      ...detail(),
      'GET /api/repos/2': () => jsonResponse(fakeRepo(2, 'otro')),
      'GET /api/repos': () => jsonResponse({ repos: [fakeRepo(1), fakeRepo(2, 'otro')] }),
    });
    renderApp('/repos/1');
    await screen.findByRole('heading', { name: 'octo-ejemplo/demo' });
    await userEvent.click(screen.getByRole('button', { name: /^demo/ }));
    await userEvent.click(await screen.findByRole('link', { name: 'octo-ejemplo/otro' }));
    expect(await screen.findByRole('heading', { name: 'octo-ejemplo/otro' })).toBeTruthy();
    expect(location()).toBe('/repos/2');
  });
});

describe('módulos registrados', () => {
  const resolved = { herramienta_prueba: { enabled: true, settings: {} } };
  const gateway = () =>
    fakeGateway({
      ...detail({ toolsResolved: resolved }),
      'GET /api/tools': () =>
        jsonResponse({
          tools: [
            {
              id: 'herramienta_prueba',
              name: 'Herramienta de prueba',
              description: 'd',
              version: '0.0.0',
              defaultSettings: {},
            },
          ],
        }),
    });
  const open = '/repos/1?tool=herramienta_prueba';

  it('abre sus pestañas desde la barra y guarda la activa en ?tab=', async () => {
    webTools.push(testModule);
    gateway();
    renderApp('/repos/1');
    await userEvent.click(await screen.findByRole('link', { name: 'Herramienta de prueba' }));
    expect(screen.getByText('pestaña primera de demo')).toBeTruthy();
    await userEvent.click(screen.getByRole('tab', { name: 'Segunda' }));
    expect(screen.getByText('pestaña segunda')).toBeTruthy();
    expect(location()).toBe(`${open}&tab=segunda`);
  });

  it('respeta ?tab= al cargar', async () => {
    webTools.push(testModule);
    gateway();
    renderApp(`${open}&tab=segunda`);
    expect(await screen.findByText('pestaña segunda')).toBeTruthy();
  });

  it('con un ?tab= desconocido muestra la primera', async () => {
    webTools.push(testModule);
    gateway();
    renderApp(`${open}&tab=nada`);
    expect(await screen.findByText('pestaña primera de demo')).toBeTruthy();
  });

  it('con una sola pantalla no muestra pestañas', async () => {
    webTools.push({ ...testModule, repoTabs: testModule.repoTabs?.slice(0, 1) });
    gateway();
    renderApp(open);
    expect(await screen.findByText('pestaña primera de demo')).toBeTruthy();
    expect(screen.queryByRole('tab')).toBeNull();
  });

  it('monta sus rutas bajo /tools/:toolId/', async () => {
    webTools.push(testModule);
    fakeGateway();
    renderApp('/tools/herramienta_prueba/panel');
    expect(await screen.findByText('página de la herramienta de prueba')).toBeTruthy();
  });

  it.each([
    '/tools/herramienta_prueba/no-existe',
    '/tools/sin_registrar',
    '/tools/sin_registrar/panel',
    '/no/existe',
  ])('%s muestra la página 404 con enlace al inicio', async (path) => {
    webTools.push(testModule);
    fakeGateway();
    renderApp(path);
    expect(await screen.findByRole('heading', { name: 'Página no encontrada' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Volver al inicio' }).getAttribute('href')).toBe('/');
  });
});
