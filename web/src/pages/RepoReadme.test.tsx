import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { apiError, fakeGateway, fakeRepo, jsonResponse, renderApp } from '../test-gateway';

afterEach(() => {
  vi.unstubAllGlobals();
});

const REPO_URL = 'https://github.com/octo-ejemplo/demo';

function setup(content: string | null, repo = fakeRepo(), toolsResolved: object = {}) {
  fakeGateway({
    'GET /api/repos/1': () => jsonResponse({ ...repo, toolsResolved }),
    'GET /api/repos/1/readme': () => jsonResponse({ content }),
  });
}

const href = (name: string) => screen.getByRole('link', { name }).getAttribute('href');

describe('pantalla inicial del repositorio', () => {
  it('muestra el README y oculta la descripción', async () => {
    const repo = fakeRepo();
    repo.config.description = 'descripción guardada';
    setup('# Título del README', repo);
    renderApp('/repos/1');
    expect(await screen.findByRole('heading', { name: 'Título del README' })).toBeTruthy();
    expect(screen.queryByText('descripción guardada')).toBeNull();
  });

  it('trata el README como no confiable: sin HTML, sin imágenes y con enlaces a GitHub', async () => {
    setup(
      [
        '<script>alert(1)</script><img src="https://ejemplo.test/x.png">',
        '[guía](./docs/guia.md) [ancla](#uso) [fuera](https://ejemplo.test/) [malo](javascript:alert(1))',
        '![captura](docs/captura.png)',
        '[![estado](https://ejemplo.test/badge.svg)](https://ejemplo.test/ci)',
      ].join('\n\n'),
    );
    const { container } = renderApp('/repos/1');
    await screen.findByRole('link', { name: 'guía' });
    expect(href('guía')).toBe(`${REPO_URL}/blob/HEAD/docs/guia.md`);
    expect(href('ancla')).toBe(`${REPO_URL}#uso`);
    expect(href('fuera')).toBe('https://ejemplo.test/');
    expect(screen.getByText('malo').getAttribute('href') ?? '').not.toContain('javascript');
    expect(href('[captura]')).toBe(`${REPO_URL}/blob/HEAD/docs/captura.png`);
    expect(href('[estado]')).toBe('https://ejemplo.test/ci');
    expect(container.querySelector('main img, script, a a')).toBeNull();
  });

  it('sin README invita a agregar uno y a escribir una descripción', async () => {
    const repo = fakeRepo();
    repo.config.github.defaultBranch = 'principal';
    setup(null, repo);
    renderApp('/repos/1');
    expect(await screen.findByText(/Suma un README/)).toBeTruthy();
    expect(href('Agregar README en GitHub')).toBe(`${REPO_URL}/new/principal?filename=README.md`);
    expect(href('Agregar una descripción')).toBe('/repos/1/settings');
  });

  it('sin README muestra la descripción guardada', async () => {
    const repo = fakeRepo();
    repo.config.description = 'descripción guardada';
    setup(null, repo);
    renderApp('/repos/1');
    expect(await screen.findByText('descripción guardada')).toBeTruthy();
    expect(href('Agregar README en GitHub')).toBe(REPO_URL);
    expect(href('Editar la descripción')).toBe('/repos/1/settings');
  });

  it('si no se puede leer lo informa y permite reintentar', async () => {
    fakeGateway({
      'GET /api/repos/1': () => jsonResponse(fakeRepo()),
      'GET /api/repos/1/readme': () => apiError(503, 'GITHUB_NOT_CONFIGURED'),
    });
    renderApp('/repos/1');
    expect(await screen.findByText(/No se pudo leer el README/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Reintentar' })).toBeTruthy();
  });

  it('con una herramienta elegida se vuelve al repositorio con el nombre de la barra', async () => {
    setup('# Inicio', fakeRepo(), { pr_reviewer: { enabled: true, settings: {} } });
    renderApp('/repos/1?tool=pr_reviewer');
    await screen.findByRole('heading', { name: 'octo-ejemplo/demo' });
    expect(screen.queryByRole('link', { name: 'Volver al repositorio' })).toBeNull();
    const header = within(screen.getAllByRole('banner')[0]!);
    await userEvent.click(await header.findByRole('link', { name: 'demo' }));
    expect(screen.getByTestId('location').textContent).toBe('/repos/1');
    expect(await screen.findByRole('heading', { name: 'Inicio' })).toBeTruthy();
  });
});
