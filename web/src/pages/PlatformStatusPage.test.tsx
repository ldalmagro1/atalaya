import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { apiError, fakeGateway, healthyBody, jsonResponse, renderApp } from '../test-gateway';

afterEach(() => vi.unstubAllGlobals());

const claude = () =>
  jsonResponse({
    groups: [
      {
        toolId: 'pr_reviewer',
        tools: [{ name: 'pr_reviewer_get_pr', description: 'Lee un PR.', access: 'read' }],
        prompts: [],
      },
    ],
  });

const gateway = (routes: Parameters<typeof fakeGateway>[0] = {}) =>
  fakeGateway({ 'GET /api/claude/manifest': claude, ...routes });

const row = async (name: string) =>
  within((await screen.findByRole('heading', { name })).closest('li') as HTMLElement);

describe('Estado de la plataforma', () => {
  it('detalla cada chequeo', async () => {
    gateway();
    renderApp('/configuracion/estado');
    expect(await screen.findByText('La plataforma está en orden.')).toBeTruthy();
    expect((await row('Gateway')).getByText(/Respondió en \d+ ms/)).toBeTruthy();
    const tool = await row('Herramienta: Revisor de PR');
    expect(tool.getByText('Responde. Versión 0.0.0.')).toBeTruthy();
    expect((await row('GitHub')).getByText(/de la cuenta persona-ejemplo/)).toBeTruthy();
    expect((await row('Jira')).getByText('Configurado.')).toBeTruthy();
    expect((await row('Claude (MCP)')).getByText(/Herramientas expuestas: 1/)).toBeTruthy();
    expect((await row('Base de datos y repositorios')).getByText(/agregados: 0/)).toBeTruthy();
  });

  it('marca las fallas y lo que falta configurar', async () => {
    gateway({
      'GET /api/health': () =>
        jsonResponse({
          ...healthyBody,
          ok: false,
          tools: [{ id: 'pr_reviewer', ok: false, version: null }],
          jiraConfigured: false,
        }),
      'GET /api/github/status': () =>
        jsonResponse({ configured: false, valid: false, login: null }),
      'GET /api/claude/manifest': () => apiError(500, 'MCP_INVALID_DECLARATION'),
    });
    renderApp('/configuracion/estado');
    expect(await screen.findByText('Chequeos con falla: 2.')).toBeTruthy();
    expect((await row('Herramienta: Revisor de PR')).getByText('Falla')).toBeTruthy();
    expect((await row('GitHub')).getByText(/Falta definir GITHUB_TOKEN/)).toBeTruthy();
    expect((await row('Jira')).getByText(/No está configurado/)).toBeTruthy();
    expect((await row('Claude (MCP)')).getByText(/MCP_INVALID_DECLARATION/)).toBeTruthy();
  });

  it('con el gateway caído solo informa eso', async () => {
    const fetchMock = fakeGateway();
    fetchMock.mockImplementation(async () => {
      throw new TypeError('fetch failed');
    });
    renderApp('/configuracion/estado');
    expect((await row('Gateway')).getByText(/No se pudo conectar/)).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'GitHub' })).toBeNull();
  });

  it('repite el chequeo con la flecha circular', async () => {
    const fetchMock = gateway();
    renderApp('/configuracion/estado');
    await screen.findByText('La plataforma está en orden.');
    const calls = () => fetchMock.mock.calls.filter(([url]) => url === '/api/github/status').length;
    const before = calls();
    await userEvent.click(screen.getByRole('button', { name: 'Repetir el chequeo' }));
    await screen.findByText('La plataforma está en orden.');
    await vi.waitFor(() => expect(calls()).toBe(before + 1));
  });
});
