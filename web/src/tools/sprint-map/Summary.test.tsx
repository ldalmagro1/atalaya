import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SprintSummaryLatest } from '@atalaya/contracts';
import { splitKeys } from '../../components/issueKeys';
import { apiError, jsonResponse, renderApp } from '../../test-gateway';
import { formatSavedAt } from './format';
import { summaryTexts } from './summaryText';
import { MAP_URL, NO_SUMMARY, fakeMap, latestUrl, sprintMapGateway } from './fixtures.test-data';

afterEach(() => vi.unstubAllGlobals());

const GENERATE = 'Generar resumen del sprint con Claude';
const COMMAND = '/mcp__atalaya__sprint_map_summarize_sprint octo-ejemplo/demo';

const saved = (rest: Partial<SprintSummaryLatest> = {}): SprintSummaryLatest => ({
  summary: {
    id: 1,
    repo: 'octo-ejemplo/demo',
    sprintId: '7',
    sprintName: 'Sprint 7',
    createdAt: '2026-03-15T12:00:00Z',
    reportedModel: 'modelo-ejemplo',
    summary:
      'Entrega la **matriz**. Depende de DEMO-2; `DEMO-1` es código, [DEMO-3](https://ejemplo.test) ya es un enlace y OTRA-9 no se conoce.\n\n<script>alert(1)</script>',
    risks: [
      {
        title: 'Cadena larga',
        detail: 'DEMO-1 antes que DEMO-2.',
        issueKeys: ['DEMO-1', 'DEMO-2', 'DEMO-3'],
      },
    ],
    suggestions: [],
    issues: ['DEMO-1', 'DEMO-2', 'DEMO-3'].map((key) => ({ key, title: null })),
  },
  changed: false,
  added: [],
  removed: [],
  ...rest,
});

const changedSummary = () =>
  saved({
    changed: true,
    added: [{ key: 'DEMO-2', title: 'Servicio de la matriz' }],
    removed: [{ key: 'DEMO-8', title: null }],
  });

type Routes = Record<string, () => Response>;

async function openMap(latest: SprintSummaryLatest = NO_SUMMARY, routes: Routes = {}) {
  const fetchMock = sprintMapGateway({
    [`GET ${MAP_URL}`]: () => jsonResponse(fakeMap()),
    [`GET ${latestUrl()}`]: () => jsonResponse(latest),
    ...routes,
  });
  renderApp('/repos/1?tool=sprint_map');
  await screen.findByRole('heading', { name: 'Sprint 7' });
  return fetchMock;
}

const dialog = () => screen.getByRole('dialog');

describe('resumen del sprint', () => {
  it('sin resumen: explica cómo generarlo, con el comando del sprint activo', async () => {
    const user = userEvent.setup();
    await openMap();
    await user.click(await screen.findByRole('button', { name: GENERATE }));

    const content = within(dialog());
    expect(content.getByRole('heading', { name: 'Generar resumen del Sprint 7' })).toBeTruthy();
    expect(content.getByText(`${COMMAND} active`)).toBeTruthy();
    expect(content.getByText(/^Resume con Atalaya el sprint activo de/)).toBeTruthy();
    expect(content.getByRole('link', { name: 'Conectar con Claude' }).getAttribute('href')).toBe(
      '/claude',
    );
    expect(content.getByText(/consume tu plan/)).toBeTruthy();
    expect(content.queryByText('Último resumen')).toBeNull();

    await user.click(content.getByRole('button', { name: 'Copiar: Comando' }));
    expect(await navigator.clipboard.readText()).toBe(`${COMMAND} active`);
  });

  it('el comando corresponde al sprint elegido', async () => {
    const user = userEvent.setup();
    await openMap(NO_SUMMARY, {
      [`GET ${MAP_URL.replace('active', '8')}`]: () =>
        jsonResponse(
          fakeMap({
            header: {
              ...fakeMap().header,
              sprint: { ...fakeMap().header.sprint, id: '8', name: 'Sprint 8' },
            },
          }),
        ),
    });
    await user.click(screen.getByRole('button', { name: /^Sprint(?! actual)/ }));
    await user.click(screen.getByRole('option', { name: 'Sprint 8 (próximo)' }));
    await screen.findByRole('heading', { name: 'Sprint 8' });
    await user.click(await screen.findByRole('button', { name: GENERATE }));

    expect(within(dialog()).getByText(`${COMMAND} 8`)).toBeTruthy();
    expect(within(dialog()).getByText(/el sprint con id 8 de/)).toBeTruthy();
  });

  it('con resumen y sin cambios: lo muestra y lo dice, sin textos para copiar', async () => {
    const user = userEvent.setup();
    await openMap(saved());
    await user.click(await screen.findByRole('button', { name: 'Ver resumen' }));

    const content = within(dialog());
    expect(content.getByRole('heading', { name: 'Resumen del Sprint 7' })).toBeTruthy();
    expect(content.getByText(/modelo-ejemplo/)).toBeTruthy();
    expect(content.getByText('matriz', { selector: 'strong' })).toBeTruthy();
    expect(content.getByText('El sprint no cambió desde este resumen.')).toBeTruthy();
    expect(content.getByRole('region', { name: 'Sugerencias' }).textContent).toContain('Ninguna');
    expect(content.queryByText('El sprint cambió desde este resumen')).toBeNull();
    expect(content.queryByRole('button', { name: /^Copiar/ })).toBeNull();
    // El HTML del resumen se ve como texto, nunca se interpreta.
    expect(dialog().querySelector('script')).toBeNull();
  });

  it('enlaza las claves conocidas y lista las que el detalle no nombra', async () => {
    const user = userEvent.setup();
    await openMap(saved());
    await user.click(await screen.findByRole('button', { name: 'Ver resumen' }));

    const content = within(dialog());
    // DEMO-2: en el texto del resumen y en el detalle del riesgo.
    expect(content.getAllByRole('button', { name: 'DEMO-2' })).toHaveLength(2);
    // En código no es un botón: solo lo es en el detalle.
    expect(content.getAllByRole('button', { name: 'DEMO-1' })).toHaveLength(1);
    expect(content.getByText('DEMO-1', { selector: 'code' })).toBeTruthy();
    // Un enlace sigue siendo enlace, y DEMO-3 se lista bajo el riesgo porque el detalle no lo nombra.
    expect(content.getByRole('link', { name: 'DEMO-3' })).toBeTruthy();
    expect(content.getAllByRole('button', { name: 'DEMO-3' })).toHaveLength(1);
    expect(content.queryByRole('button', { name: 'OTRA-9' })).toBeNull();
  });

  it('una clave cierra el diálogo y abre el detalle de la historia', async () => {
    const user = userEvent.setup();
    await openMap(saved());
    await user.click(await screen.findByRole('button', { name: 'Ver resumen' }));
    await user.click(within(dialog()).getAllByRole('button', { name: 'DEMO-2' })[0]!);

    expect(await screen.findByRole('dialog', { name: 'Detalle de DEMO-2' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Resumen del Sprint 7' })).toBeNull();
  });

  it('con el sprint cambiado: avisa dentro del diálogo y ofrece armar uno nuevo', async () => {
    const user = userEvent.setup();
    await openMap(changedSummary());
    const button = await screen.findByRole('button', { name: 'Ver resumen' });
    // El aviso no está en el encabezado: solo dentro del diálogo.
    expect(screen.queryByText(/El sprint cambió/)).toBeNull();
    await user.click(button);

    const content = within(dialog());
    expect(content.getByText('El sprint cambió desde este resumen')).toBeTruthy();
    const rows = content
      .getAllByRole('listitem')
      .map((item) => item.textContent)
      .filter((text) => text.startsWith('Se '));
    // Los puntos salen del mapa: de las que salieron no se conocen.
    expect(rows).toEqual(['Se sumó DEMO-2 · Servicio de la matriz (5 pts).', 'Se quitó DEMO-8.']);
    expect(content.getByText('Armar un resumen nuevo con los cambios')).toBeTruthy();
    expect(content.getByText(`${COMMAND} active`)).toBeTruthy();
    expect(content.queryByText('El sprint no cambió desde este resumen.')).toBeNull();
  });

  it('al cerrar el diálogo vuelve a consultar y el botón cambia', async () => {
    const user = userEvent.setup();
    let latest: SprintSummaryLatest = NO_SUMMARY;
    await openMap(NO_SUMMARY, { [`GET ${latestUrl()}`]: () => jsonResponse(latest) });
    await user.click(await screen.findByRole('button', { name: GENERATE }));

    latest = saved();
    await user.click(within(dialog()).getByRole('button', { name: 'Cerrar' }));

    expect(await screen.findByRole('button', { name: 'Ver resumen' })).toBeTruthy();
  });

  it('si la consulta falla, el mapa sigue completo y se puede reintentar', async () => {
    const user = userEvent.setup();
    let fails = true;
    await openMap(NO_SUMMARY, {
      [`GET ${latestUrl()}`]: () =>
        fails ? apiError(502, 'TOOL_UNAVAILABLE') : jsonResponse(NO_SUMMARY),
    });
    const retry = await screen.findByRole('button', { name: 'Reintentar' });
    expect(screen.getByText('No se pudo consultar el resumen del sprint.')).toBeTruthy();
    expect(document.querySelector('[data-node-key="DEMO-1"]')).toBeTruthy();
    expect(screen.getByLabelText('Riesgos')).toBeTruthy();
    expect(screen.queryByRole('button', { name: GENERATE })).toBeNull();

    fails = false;
    await user.click(retry);

    expect(await screen.findByRole('button', { name: GENERATE })).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Reintentar' })).toBeNull());
  });
});

describe('resumen del sprint: casos de la revisión', () => {
  it('con el panel de una historia abierto, el botón lo reemplaza por el diálogo', async () => {
    const user = userEvent.setup();
    await openMap();
    const button = await screen.findByRole('button', { name: GENERATE });
    await user.click(document.querySelector<HTMLElement>('[data-node-key="DEMO-2"]')!);
    const panel = () => screen.queryByRole('dialog', { name: 'Detalle de DEMO-2' });
    expect(panel()).toBeTruthy();

    // Apretar el botón no cierra el panel: la página no se corre antes del click.
    fireEvent.mouseDown(button);
    expect(panel()).toBeTruthy();

    // Con el teclado no hay `mousedown`: el panel se cierra igual.
    button.focus();
    await user.keyboard('{Enter}');
    expect(panel()).toBeNull();
    expect(screen.getByRole('heading', { name: 'Generar resumen del Sprint 7' })).toBeTruthy();
  });

  it('si falla una nueva consulta, avisa aunque conserve la anterior', async () => {
    const user = userEvent.setup();
    let fails = false;
    await openMap(NO_SUMMARY, {
      [`GET ${latestUrl()}`]: () =>
        fails ? apiError(502, 'TOOL_UNAVAILABLE') : jsonResponse(NO_SUMMARY),
    });
    await user.click(await screen.findByRole('button', { name: GENERATE }));

    fails = true;
    await user.click(within(dialog()).getByRole('button', { name: 'Cerrar' }));

    expect(await screen.findByText('No se pudo consultar el resumen del sprint.')).toBeTruthy();
    expect(screen.getByRole('button', { name: GENERATE })).toBeTruthy();
  });
});

describe('textos del resumen', () => {
  it('arma el comando con lo elegido en el selector', () => {
    expect(summaryTexts('a/b', 'active').command).toMatch(/ a\/b active$/);
    expect(summaryTexts('a/b', '12').command).toMatch(/ a\/b 12$/);
  });

  it('solo parte el texto en las claves conocidas y enteras', () => {
    const keys = new Set(['AB-1']);
    expect(splitKeys('AB-1, AB-12, XAB-1 y AB-1-rama', keys).filter((part) => part.key)).toEqual([
      { text: 'AB-1', key: 'AB-1' },
    ]);
  });

  it('dice «Hoy» solo para un resumen de hoy', () => {
    const now = new Date(2026, 2, 15, 18, 0).getTime();
    expect(formatSavedAt(new Date(2026, 2, 15, 10, 15).toISOString(), now)).toBe('Hoy, 10:15');
    expect(formatSavedAt(new Date(2026, 2, 14, 10, 15).toISOString(), now)).toBe(
      '14 mar 2026, 10:15',
    );
    expect(formatSavedAt('sin fecha', now)).toBe('sin fecha');
  });
});
