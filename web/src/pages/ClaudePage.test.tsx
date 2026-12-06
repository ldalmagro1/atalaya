import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MCP_REGISTER_COMMAND, mcpRemoteRegisterCommand } from '@atalaya/contracts';
import { apiError, fakeGateway, healthyBody, jsonResponse, renderApp } from '../test-gateway';

afterEach(() => vi.unstubAllGlobals());

const manifest = {
  groups: [
    {
      toolId: 'pr_reviewer',
      tools: [
        { name: 'pr_reviewer_get_pr', description: 'Lee un PR.', access: 'read' },
        { name: 'pr_reviewer_save_draft', description: 'Guarda un borrador.', access: 'draft' },
      ],
      prompts: [{ name: 'pr_reviewer_review', description: 'Instrucciones de revisión.' }],
    },
  ],
};

const HOSTNAME = 'atalaya.ejemplo.test';
const published = { accessEnabled: true, publicHostname: HOSTNAME, updateTime: '04:00' };

const withManifest = (body: unknown = manifest, instance: unknown = published) =>
  fakeGateway({
    'GET /api/claude/manifest': () => jsonResponse(body),
    'GET /api/system/instance': () => jsonResponse(instance),
  });

const copyButtons = () => screen.getAllByRole('button', { name: 'Copiar' });

describe('Conectar con Claude', () => {
  it('se abre desde Configuración', async () => {
    fakeGateway();
    renderApp('/configuracion');
    await userEvent.click(screen.getByRole('link', { name: 'Conectar con Claude' }));
    expect(screen.getByRole('heading', { level: 1, name: 'Conectar con Claude' })).toBeTruthy();
    expect(screen.getByTestId('location').textContent).toBe('/claude');
  });

  it('lista herramientas y prompts agrupados, con su acceso', async () => {
    const fetchMock = withManifest();
    renderApp('/claude');
    const group = (await screen.findByRole('heading', { name: 'Revisor de PR' })).closest('div');
    expect(group).toBeTruthy();
    const card = within(group as HTMLElement);
    const getPr = card.getByText('pr_reviewer_get_pr').parentElement as HTMLElement;
    expect(within(getPr).getByText('read')).toBeTruthy();
    const save = card.getByText('pr_reviewer_save_draft').parentElement as HTMLElement;
    expect(within(save).getByText('draft')).toBeTruthy();
    expect(card.getByText('Guarda un borrador.')).toBeTruthy();
    expect(card.getByRole('heading', { name: 'Prompts' })).toBeTruthy();
    expect(card.getByText('pr_reviewer_review')).toBeTruthy();
    expect(fetchMock.mock.calls.some(([url]) => url === '/api/claude/manifest')).toBe(true);
  });

  it('muestra la nota fija sobre el consumo y la publicación', async () => {
    withManifest();
    renderApp('/claude');
    expect(
      await screen.findByText(
        'Las revisiones las hace Claude en tu sesión y consumen tu plan. Ninguna herramienta MCP publica en GitHub: publicar solo se puede desde esta web.',
      ),
    ).toBeTruthy();
  });

  it('copia el comando de registro', async () => {
    withManifest();
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    renderApp('/claude');
    expect(screen.getByText(MCP_REGISTER_COMMAND)).toBeTruthy();
    await userEvent.click(copyButtons()[0]!);
    expect(writeText).toHaveBeenCalledWith(MCP_REGISTER_COMMAND);
    expect(await screen.findByText('Comando copiado.')).toBeTruthy();
  });

  it('avisa si no se pudo copiar', async () => {
    withManifest();
    const writeText = vi.fn(async () => {
      throw new Error('denegado');
    });
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    renderApp('/claude');
    await userEvent.click(copyButtons()[0]!);
    expect(await screen.findByText(/No se pudo copiar/)).toBeTruthy();
  });

  it('muestra el registro desde otra computadora y copia su comando', async () => {
    withManifest();
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    renderApp('/claude');
    const command = mcpRemoteRegisterCommand(HOSTNAME);
    expect(await screen.findByText(command)).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Desde otra computadora' })).toBeTruthy();
    await userEvent.click(copyButtons()[1]!);
    expect(writeText).toHaveBeenLastCalledWith(command);
    expect(screen.getByText('Authenticate')).toBeTruthy();
    expect(screen.getByText(/No hay claves que copiar ni pegar/)).toBeTruthy();
  });

  it('en una instalación solo local explica qué falta para publicarla, sin comando', async () => {
    withManifest(manifest, { accessEnabled: false, publicHostname: null, updateTime: '04:00' });
    renderApp('/claude');
    expect(await screen.findByText(/Esta instalación no está publicada/)).toBeTruthy();
    expect(screen.queryByText('Authenticate')).toBeNull();
    expect(copyButtons()).toHaveLength(1);
  });

  it('no muestra un comando con el marcador mientras carga ni si falla el dominio', async () => {
    fakeGateway({
      'GET /api/claude/manifest': () => jsonResponse(manifest),
      'GET /api/system/instance': () => apiError(500, 'INTERNAL_ERROR'),
    });
    renderApp('/claude');
    expect(await screen.findByText('No se pudo saber el dominio publicado.')).toBeTruthy();
    expect(screen.queryByText(/<su-dominio>/)).toBeNull();
    expect(screen.queryByText('Authenticate')).toBeNull();
    expect(screen.getByRole('button', { name: 'Reintentar' })).toBeTruthy();
  });

  it('explica qué hacer con la ruta del repositorio', async () => {
    withManifest();
    renderApp('/claude');
    expect(await screen.findByText(/ruta absoluta de la carpeta donde clonaste/)).toBeTruthy();
  });

  it('con el gateway caído muestra un mensaje claro y deja reintentar', async () => {
    const fetchMock = fakeGateway();
    fetchMock.mockImplementation(async () => {
      throw new TypeError('fetch failed');
    });
    renderApp('/claude');
    // La barra de arriba tiene un aviso parecido: se mira solo el contenido de la página.
    const page = within(screen.getByRole('main'));
    expect(await page.findByText('No se pudo cargar la lista.')).toBeTruthy();
    // Fallan la lista y el dominio publicado: cada tarjeta lo avisa y deja reintentar.
    expect(page.getAllByText(/No se pudo conectar con el gateway/)).toHaveLength(2);
    expect(page.getAllByRole('button', { name: 'Reintentar' })).toHaveLength(2);
    // El comando local sigue disponible; el remoto no, porque no se sabe el dominio.
    expect(page.getAllByRole('button', { name: 'Copiar' })).toHaveLength(1);
  });

  it('con un error del gateway muestra su mensaje', async () => {
    fakeGateway({ 'GET /api/claude/manifest': () => apiError(500, 'MCP_INVALID_DECLARATION') });
    renderApp('/claude');
    expect(await screen.findByText(/mensaje del gateway: MCP_INVALID_DECLARATION/)).toBeTruthy();
  });

  it('sin herramientas MCP lo dice', async () => {
    withManifest({ groups: [] });
    renderApp('/claude');
    expect(await screen.findByText('Todavía no hay herramientas MCP')).toBeTruthy();
  });

  it('avisa qué herramientas no responden', async () => {
    fakeGateway({
      'GET /api/claude/manifest': () => jsonResponse({ groups: [] }),
      'GET /api/health': () =>
        jsonResponse({
          ...healthyBody,
          ok: false,
          tools: [{ id: 'pr_reviewer', ok: false, version: null }],
        }),
    });
    renderApp('/claude');
    expect(await screen.findByText('Herramientas sin respuesta:')).toBeTruthy();
    expect(screen.getByText(/pr_reviewer\. No aparecen/)).toBeTruthy();
  });
});
