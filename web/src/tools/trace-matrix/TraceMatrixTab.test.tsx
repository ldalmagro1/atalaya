import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { apiError, jsonResponse, renderApp } from '../../test-gateway';
import {
  API,
  LATEST_URL,
  MATRICES_URL,
  PATH,
  fakeMatrix,
  traceMatrixGateway,
} from './fixtures.test-data';

afterEach(() => vi.unstubAllGlobals());

async function openMatrix(routes: Parameters<typeof traceMatrixGateway>[0] = {}) {
  const fetchMock = traceMatrixGateway(routes);
  renderApp(PATH);
  await screen.findByRole('heading', { name: 'Matriz de trazabilidad' });
  return fetchMock;
}

const rowOf = (key: string) =>
  screen.getByRole('button', { name: `Abrir el detalle de ${key}` }).closest('tr')!;

describe('matriz de trazabilidad', () => {
  it('muestra la cobertura, el escaneo y un botón por estado con su conteo', async () => {
    await openMatrix();

    expect(screen.getByText('41.7 %')).toBeTruthy();
    expect(screen.getByText('6 / 11')).toBeTruthy();
    expect(screen.getByText('+11,7 puntos desde el escaneo anterior')).toBeTruthy();
    expect(screen.getByText(/rama main · 38 archivos de prueba/)).toBeTruthy();
    expect(
      screen
        .getByRole('progressbar', { name: 'Cobertura de trazabilidad' })
        .getAttribute('aria-valuenow'),
    ).toBe('41.7');
    const states = screen.getByRole('group', { name: 'Filtrar por estado' });
    expect(within(states).getByText('Cubierto · 6')).toBeTruthy();
    expect(within(states).getByText('Sin pruebas · 2')).toBeTruthy();
    expect(within(states).getByText('En curso · 1')).toBeTruthy();
    expect(within(states).getByText('Sin implementar · 2')).toBeTruthy();
    expect(within(states).getByText('Código sin User Story · 1')).toBeTruthy();
  });

  it('una User Story con dos PR, uno fusionado y otro abierto, muestra los dos en la tabla y en el detalle', async () => {
    await openMatrix();

    const row = rowOf('DEMO-2');
    expect(within(row).getByText('PR #20 · #21')).toBeTruthy();
    expect(within(row).getByText('1 fusionado y 1 abierto · 1 commit')).toBeTruthy();

    await userEvent.click(within(row).getByRole('button', { name: 'Abrir el detalle de DEMO-2' }));
    const panel = await screen.findByRole('dialog', { name: 'Detalle de DEMO-2' });
    expect(within(panel).getByText('Pull requests · 2')).toBeTruthy();
    expect(within(panel).getByText('PR #20')).toBeTruthy();
    expect(within(panel).getByText('PR #21')).toBeTruthy();
    expect(within(panel).getByText(/Fusionado en main/)).toBeTruthy();
    expect(within(panel).getByText('Abierto')).toBeTruthy();
  });

  it('pagina de a 10 filas con el texto correcto en la primera y la última página', async () => {
    await openMatrix();

    expect(screen.getByText('Mostrando 1–10 de 12 filas')).toBeTruthy();
    expect(document.querySelectorAll('tbody tr')).toHaveLength(10);
    expect(screen.getByRole('button', { name: 'Anterior' }).hasAttribute('disabled')).toBe(true);
    expect(screen.getByRole('button', { name: 'Página 1' }).getAttribute('aria-current')).toBe(
      'page',
    );

    await userEvent.click(screen.getByRole('button', { name: 'Siguiente' }));
    expect(screen.getByText('Mostrando 11–12 de 12 filas')).toBeTruthy();
    expect(document.querySelectorAll('tbody tr')).toHaveLength(2);
    expect(screen.getByRole('button', { name: 'Siguiente' }).hasAttribute('disabled')).toBe(true);

    await userEvent.click(screen.getByRole('button', { name: 'Página 1' }));
    expect(screen.getByText('Mostrando 1–10 de 12 filas')).toBeTruthy();
  });

  it('filtra por «Sin pruebas», selecciona filas y las quita', async () => {
    await openMatrix();

    const states = screen.getByRole('group', { name: 'Filtrar por estado' });
    await userEvent.click(within(states).getByRole('button', { name: 'Sin pruebas · 2' }));
    expect(document.querySelectorAll('tbody tr')).toHaveLength(2);
    expect(screen.getByText('2 filas · estado Sin pruebas')).toBeTruthy();

    await userEvent.click(screen.getByRole('checkbox', { name: 'Seleccionar todas' }));
    const selection = screen.getByRole('region', { name: 'Selección' });
    expect(within(selection).getByText('2 seleccionadas')).toBeTruthy();
    expect(within(selection).getByText(/DEMO-3, DEMO-4/)).toBeTruthy();
    // La selección no trae acciones sobre las User Stories: son de otra historia.
    expect(within(selection).getAllByRole('button')).toHaveLength(1);

    await userEvent.click(within(selection).getByRole('button', { name: 'Quitar selección' }));
    expect(screen.queryByRole('region', { name: 'Selección' })).toBeNull();
  });

  it('busca por clave o texto y avisa si nada coincide', async () => {
    await openMatrix();

    await userEvent.type(
      screen.getByRole('searchbox', { name: 'Buscar por clave o texto' }),
      'DEMO-6',
    );
    expect(document.querySelectorAll('tbody tr')).toHaveLength(1);

    await userEvent.clear(screen.getByRole('searchbox'));
    await userEvent.type(screen.getByRole('searchbox'), 'no existe');
    expect(screen.getByText('Nada coincide con los filtros.')).toBeTruthy();
  });

  it('desde un hallazgo se llega a su fila y se abre su detalle', async () => {
    await openMatrix();

    const gaps = screen.getByLabelText('Huecos');
    await userEvent.click(within(gaps).getByRole('button', { name: 'DEMO-7' }));
    const panel = await screen.findByRole('dialog', { name: 'Detalle de DEMO-7' });
    expect(within(panel).getByText('Sin implementar')).toBeTruthy();
    expect(within(panel).getByText('Done')).toBeTruthy();
  });

  it('«Ver arriba» filtra la tabla con todos los huecos', async () => {
    await openMatrix();

    const gaps = screen.getByLabelText('Huecos');
    // Muestra como máximo 3 por categoría.
    expect(within(gaps).getAllByRole('listitem').length).toBeLessThanOrEqual(6);
    await userEvent.click(within(gaps).getByRole('button', { name: 'Ver arriba' }));
    expect(screen.getByText('Mostrando todos los huecos')).toBeTruthy();
    expect(document.querySelectorAll('tbody tr')).toHaveLength(3);

    await userEvent.click(screen.getByRole('button', { name: 'Quitar filtro' }));
    expect(document.querySelectorAll('tbody tr')).toHaveLength(10);
  });

  it('el detalle muestra el eslabón vacío y la referencia parecida', async () => {
    await openMatrix();

    await userEvent.click(screen.getByRole('button', { name: 'Abrir el detalle de DEMO-3' }));
    const panel = await screen.findByRole('dialog', { name: 'Detalle de DEMO-3' });
    expect(within(panel).getByText('Ninguna prueba vinculada')).toBeTruthy();
    expect(within(panel).getByText('DMO-3')).toBeTruthy();
    expect(panel.querySelector('[data-gap="true"]')).not.toBeNull();
    expect(within(panel).getByText('Sprint 7')).toBeTruthy();
    expect(within(panel).getByText('Ana Pérez')).toBeTruthy();
  });

  it('ningún texto de la herramienta dice «issue» ni «tarea», y los estados llevan texto', async () => {
    await openMatrix();
    await userEvent.click(screen.getByRole('button', { name: 'Abrir el detalle de DEMO-2' }));
    await screen.findByRole('dialog', { name: 'Detalle de DEMO-2' });

    const text = document.body.textContent ?? '';
    expect(text).not.toMatch(/issue|tarea/i);
    for (const label of ['Cubierto', 'Sin pruebas', 'En curso', 'Sin implementar']) {
      expect(screen.getAllByText(label).length).toBeGreaterThan(0);
    }
    expect(within(rowOf('DEMO-1')).getByText('Cubierto')).toBeTruthy();
    expect(within(rowOf('DEMO-6')).getByText('Sin implementar')).toBeTruthy();
  });

  it('sin escaneos previos ofrece escanear, y escanear pide refresh y muestra la matriz', async () => {
    let scanned = false;
    const fetchMock = await openEmpty(
      () => scanned,
      () => (scanned = true),
    );
    await userEvent.click(screen.getByRole('button', { name: 'Escanear el repositorio' }));
    await screen.findByText('41.7 %');

    const post = fetchMock.mock.calls.find(([url]) => url === MATRICES_URL)!;
    expect(JSON.parse((post[1] as RequestInit).body as string)).toEqual({
      repo: 'octo-ejemplo/demo',
      refresh: true,
    });
  });

  it('con un escaneo en curso sigue a la vista la matriz anterior', async () => {
    let finish: (() => void) | undefined;
    const gate = new Promise<void>((resolve) => (finish = resolve));
    await openMatrix({
      [`POST ${MATRICES_URL}`]: () => jsonResponse({ ...runningBase(), status: 'running' }, 202),
      [`GET ${API}/matrices/2`]: async () => {
        await gate;
        return jsonResponse(fakeMatrix({ matrixId: 2, previousPercent: 41.7 }));
      },
    });

    await userEvent.click(screen.getByRole('button', { name: 'Escanear de nuevo' }));
    expect(screen.getByText(/Escaneando de nuevo…/)).toBeTruthy();
    expect(screen.getByText('41.7 %')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Escanear de nuevo' }).hasAttribute('disabled')).toBe(
      true,
    );
    finish?.();
    await waitFor(() => expect(screen.queryByText(/Escaneando de nuevo…/)).toBeNull(), {
      timeout: 4000,
    });
  });

  it('un escaneo fallido deja la matriz guardada y avisa', async () => {
    await openMatrix({
      [`POST ${MATRICES_URL}`]: () => apiError(502, 'GITHUB_UNAVAILABLE'),
    });
    await userEvent.click(screen.getByRole('button', { name: 'Escanear de nuevo' }));
    expect(await screen.findByText(/El último escaneo falló/)).toBeTruthy();
    expect(screen.getByText('41.7 %')).toBeTruthy();
  });

  it('un error al cargar ofrece reintentar', async () => {
    let fail = true;
    traceMatrixGateway({
      [`GET ${LATEST_URL}`]: () => (fail ? apiError(500, 'INTERNAL') : jsonResponse(fakeMatrix())),
    });
    renderApp(PATH);
    await screen.findByText('No se pudo cargar la matriz');
    fail = false;
    await userEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
    await screen.findByText('41.7 %');
  });

  it('sin proyecto de Jira vinculado lo dice y lleva a la configuración', async () => {
    traceMatrixGateway({
      [`GET ${LATEST_URL}`]: () => jsonResponse(null),
      [`POST ${MATRICES_URL}`]: () => apiError(400, 'JIRA_NOT_LINKED'),
    });
    renderApp(PATH);
    await userEvent.click(await screen.findByRole('button', { name: 'Escanear el repositorio' }));
    await screen.findByText('Falta el proyecto de Jira');
    expect(screen.getByRole('link', { name: 'Vincular proyecto' }).getAttribute('href')).toBe(
      '/repos/1/settings',
    );
  });

  it('un escaneo incompleto avisa con las advertencias', async () => {
    await openMatrix({
      [`GET ${LATEST_URL}`]: () =>
        jsonResponse(fakeMatrix({ warnings: ['PULL_REQUESTS_TRUNCATED'], stale: true })),
    });
    expect(screen.getByText(/GitHub no entregó todos los pull requests/)).toBeTruthy();
    expect(screen.getByText(/Jira no respondió/)).toBeTruthy();
  });
});

const runningBase = () => ({
  matrixId: 2,
  repo: 'octo-ejemplo/demo',
  startedAt: '2026-12-15T11:00:00.000Z',
  scope: { types: ['story', 'task', 'bug'], sprintId: null },
});

async function openEmpty(isScanned: () => boolean, onStart: () => void) {
  const fetchMock = traceMatrixGateway({
    [`GET ${LATEST_URL}`]: () => jsonResponse(isScanned() ? fakeMatrix() : null),
    [`POST ${MATRICES_URL}`]: () => {
      onStart();
      return jsonResponse({ ...runningBase(), status: 'running' }, 202);
    },
    [`GET ${API}/matrices/2`]: () => jsonResponse(fakeMatrix({ matrixId: 2 })),
  });
  renderApp(PATH);
  await screen.findByText('Todavía no se escaneó este repositorio');
  return fetchMock;
}
