import { screen, within } from '@testing-library/react';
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
  it('muestra el encabezado y explica que no hay pestañas', async () => {
    fakeGateway(detail());
    renderApp('/repos/1');
    expect(await screen.findByRole('heading', { name: 'octo-ejemplo/demo' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Ver en GitHub' }).getAttribute('href')).toBe(
      'https://github.com/octo-ejemplo/demo',
    );
    expect(screen.queryByText(/Rama por defecto/)).toBeNull();
    expect(screen.getByText(/Todavía no hay pestañas/)).toBeTruthy();
  });

  it('funciona sin toolsResolved', async () => {
    fakeGateway(detail());
    renderApp('/repos/1');
    await screen.findByRole('heading', { name: 'octo-ejemplo/demo' });
    expect(screen.queryByText(/Herramientas habilitadas|herramientas habilitadas/)).toBeNull();
  });

  it('con toolsResolved muestra solo las herramientas habilitadas', async () => {
    fakeGateway(
      detail({
        toolsResolved: {
          pr_reviewer: { enabled: true, settings: {} },
          apagada: { enabled: false, settings: {} },
          caida: { enabled: true, settings: {}, unavailable: true },
        },
      }),
    );
    renderApp('/repos/1');
    const list = await screen.findByRole('list', { name: 'Herramientas habilitadas' });
    expect(await within(list).findByText('Revisor de PRs')).toBeTruthy();
    expect(within(list).getByText('caida (sin respuesta)')).toBeTruthy();
    expect(within(list).queryByText('apagada')).toBeNull();
  });

  it('informa si no hay ninguna habilitada', async () => {
    fakeGateway(detail({ toolsResolved: {} }));
    renderApp('/repos/1');
    expect(await screen.findByText(/No hay herramientas habilitadas/)).toBeTruthy();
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
    await userEvent.click(screen.getByRole('button', { name: /Repositorios/ }));
    await userEvent.click(await screen.findByRole('link', { name: 'octo-ejemplo/otro' }));
    expect(await screen.findByRole('heading', { name: 'octo-ejemplo/otro' })).toBeTruthy();
    expect(location()).toBe('/repos/2');
  });
});

describe('módulos registrados', () => {
  it('suma sus pestañas y guarda la activa en ?tab=', async () => {
    webTools.push(testModule);
    fakeGateway(detail());
    renderApp('/repos/1');
    expect(await screen.findByText('pestaña primera de demo')).toBeTruthy();
    await userEvent.click(screen.getByRole('tab', { name: 'Segunda' }));
    expect(screen.getByText('pestaña segunda')).toBeTruthy();
    expect(location()).toBe('/repos/1?tab=segunda');
  });

  it('respeta ?tab= al cargar y el orden del registro', async () => {
    webTools.push(testModule, {
      toolId: 'otra',
      repoTabs: [{ id: 'tercera', label: 'Tercera', component: () => <p>pestaña tercera</p> }],
    });
    fakeGateway(detail());
    renderApp('/repos/1?tab=tercera');
    expect(await screen.findByText('pestaña tercera')).toBeTruthy();
    expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual([
      'Primera',
      'Segunda',
      'Tercera',
    ]);
  });

  it('con un ?tab= desconocido muestra la primera', async () => {
    webTools.push(testModule);
    fakeGateway(detail());
    renderApp('/repos/1?tab=nada');
    expect(await screen.findByText('pestaña primera de demo')).toBeTruthy();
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
