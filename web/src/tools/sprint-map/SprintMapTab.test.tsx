import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { apiError, jsonResponse, renderApp } from '../../test-gateway';
import {
  MAP_REFRESH_URL,
  MAP_URL,
  fakeMap,
  minutesAgo,
  sprintMapGateway,
} from './fixtures.test-data';

afterEach(() => vi.unstubAllGlobals());

const PATH = '/repos/1?tool=sprint_map';
const mapRoute = (map = fakeMap()): Record<string, () => Response> => ({
  [`GET ${MAP_URL}`]: () => jsonResponse(map),
});
const nodeButton = (key: string) =>
  document.querySelector<HTMLButtonElement>(`[data-node-key="${key}"]`)!;

async function openMap(routes = mapRoute(), settings: object = {}) {
  const fetchMock = sprintMapGateway(routes, settings);
  renderApp(PATH);
  await screen.findByRole('heading', { name: 'Sprint 7' });
  return fetchMock;
}

const calls = (fetchMock: ReturnType<typeof sprintMapGateway>, url: string) =>
  fetchMock.mock.calls.filter(([called]) => called === url).length;

describe('mapa del sprint', () => {
  it('muestra el encabezado, las capas y un nodo por historia con su estado en texto', async () => {
    await openMap();

    expect(screen.getByText('1 / 4')).toBeTruthy();
    expect(screen.getByText('3 / 12')).toBeTruthy();
    expect(screen.getByText(/5 días hábiles restantes/)).toBeTruthy();
    expect(
      screen.getByRole('progressbar', { name: 'Avance del sprint' }).getAttribute('aria-valuenow'),
    ).toBe('25');
    expect(screen.getByText('Capa 1 · sin bloqueos')).toBeTruthy();
    expect(screen.getByText('Capa 3')).toBeTruthy();
    // El estado se repite por texto, no solo por color.
    expect(nodeButton('DEMO-1').textContent).toContain('3 pts · Done · AP');
    expect(nodeButton('DEMO-2').textContent).toContain('5 pts · In Progress · BG');
    expect(nodeButton('DEMO-3').textContent).toContain('4 pts · Bloqueada · AP');
    expect(nodeButton('DEMO-4').textContent).toContain('Sin estimar · To Do · Sin responsable');
    expect(screen.queryByRole('button', { name: /actualizar/i })).toBeNull();
    expect(screen.getByRole('list', { name: 'Leyenda del diagrama' }).textContent).toContain(
      'Línea gruesa: camino crítico',
    );
  });

  it('debajo del diagrama muestra las acciones y los riesgos', async () => {
    await openMap();
    const actions = screen.getByLabelText('Qué hacer ahora');
    expect(within(actions).getByRole('button', { name: 'Bloqueadas · 1' })).toBeTruthy();
    const steps = within(within(actions).getByRole('list', { name: 'Recomendación' }))
      .getAllByRole('listitem')
      .map((item) => item.textContent);
    expect(steps).toEqual([
      'Empezar DEMO-4 · Historia DEMO-4',
      'Terminar DEMO-2 · Servicio de la matriz: destraba 1 historia del camino crítico',
    ]);
    const risks = screen.getByLabelText('Riesgos');
    expect(within(risks).getByText('Camino crítico · 12 pts')).toBeTruthy();
    expect(within(risks).getByText('DEMO-1 → DEMO-2 → DEMO-3')).toBeTruthy();
    expect(within(risks).getByText('DEMO-2 bloquea 3 historias del sprint')).toBeTruthy();
    // Sin ciclos, el apartado lo dice.
    expect(within(risks).getByText('Ninguno', { selector: 'div' })).toBeTruthy();
  });

  it('recorre el flujo: agrupar, abrir una historia, abrir una que la bloquea y filtrar', async () => {
    const user = userEvent.setup();
    await openMap();

    await user.click(screen.getByRole('button', { name: /^Agrupar/ }));
    await user.click(screen.getByRole('option', { name: 'Responsable' }));
    expect(document.querySelector('[data-lane="Ana Pérez"]')).toBeTruthy();
    expect(document.querySelector('[data-lane="Beto Gómez"]')).toBeTruthy();
    expect(document.querySelector('[data-lane="Sin responsable"]')).toBeTruthy();

    await user.click(nodeButton('DEMO-2'));
    const panel = await screen.findByRole('dialog', { name: 'Detalle de DEMO-2' });
    expect(await within(panel).findByText('Título completo de DEMO-2')).toBeTruthy();
    expect(within(panel).getByText('Matriz de trazabilidad')).toBeTruthy();
    expect(within(panel).getByText('Leído de Jira hace 3 minutos · solo lectura')).toBeTruthy();
    expect(within(panel).getByRole('link', { name: 'Abrir en Jira' }).getAttribute('href')).toBe(
      'https://ejemplo.atlassian.net/browse/DEMO-2',
    );
    // La cadena queda resaltada y el resto atenuado.
    expect(nodeButton('DEMO-2').getAttribute('aria-pressed')).toBe('true');
    expect(nodeButton('DEMO-4').classList.contains('opacity-35')).toBe(true);
    expect(nodeButton('DEMO-1').classList.contains('opacity-35')).toBe(false);
    expect(screen.getByText(/Cadena de DEMO-2 resaltada/)).toBeTruthy();

    // El Markdown trae casillas de solo lectura y no interpreta HTML.
    const boxes = within(panel).getAllByRole('checkbox');
    expect(boxes.map((box) => (box as HTMLInputElement).checked)).toEqual([true, false]);
    expect(boxes.every((box) => (box as HTMLInputElement).disabled)).toBe(true);
    expect(document.querySelector('script')).toBeNull();

    // Desde el detalle se abre el de la historia que la bloquea.
    await user.click(within(panel).getByRole('button', { name: 'DEMO-1' }));
    expect(await screen.findByRole('dialog', { name: 'Detalle de DEMO-1' })).toBeTruthy();
    expect(await screen.findByText('Título completo de DEMO-1')).toBeTruthy();

    // Una lista de «Qué hacer ahora» resalta sus historias y cierra el panel.
    await user.click(screen.getByRole('button', { name: 'Bloqueadas · 1' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(nodeButton('DEMO-3').classList.contains('opacity-35')).toBe(false);
    expect(nodeButton('DEMO-1').classList.contains('opacity-35')).toBe(true);
    expect(
      screen.getByRole('button', { name: 'Bloqueadas · 1' }).getAttribute('aria-pressed'),
    ).toBe('true');
    await user.click(screen.getByRole('button', { name: 'Bloqueadas · 1' }));
    expect(nodeButton('DEMO-1').classList.contains('opacity-35')).toBe(false);
  });

  it('Escape y ✕ cierran el panel y devuelven el foco al nodo', async () => {
    const user = userEvent.setup();
    await openMap();

    await user.click(nodeButton('DEMO-2'));
    const panel = await screen.findByRole('dialog', { name: 'Detalle de DEMO-2' });
    await waitFor(() =>
      expect(document.activeElement).toBe(within(panel).getByRole('button', { name: 'Cerrar' })),
    );
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(nodeButton('DEMO-2')));

    await user.click(nodeButton('DEMO-1'));
    await user.click(await screen.findByRole('button', { name: 'Cerrar' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(nodeButton('DEMO-1')));
  });

  it('el panel sigue a la barra de la plataforma al hacer scroll, sin dejar un hueco arriba', async () => {
    const user = userEvent.setup();
    await openMap();
    const bar = document.querySelector('header')!;
    let bottom = 56;
    bar.getBoundingClientRect = () => ({ bottom }) as DOMRect;

    await user.click(nodeButton('DEMO-2'));
    const panel = await screen.findByRole('dialog', { name: 'Detalle de DEMO-2' });
    expect(panel.style.top).toBe('56px');
    // La barra sale de la pantalla: el panel sube hasta el borde.
    bottom = -300;
    act(() => {
      window.dispatchEvent(new Event('scroll'));
    });
    expect(panel.style.top).toBe('0px');
    bottom = 20;
    act(() => {
      window.dispatchEvent(new Event('scroll'));
    });
    expect(panel.style.top).toBe('20px');
  });

  it('un click fuera del panel lo cierra; sobre otro nodo, abre ese', async () => {
    const user = userEvent.setup();
    await openMap();

    await user.click(nodeButton('DEMO-2'));
    await screen.findByRole('dialog', { name: 'Detalle de DEMO-2' });
    // La barra del diagrama (agrupar, zoom) no cierra el detalle.
    await user.click(screen.getByRole('button', { name: 'Acercar' }));
    expect(screen.queryByRole('dialog')).not.toBeNull();
    // Dentro del panel no se cierra.
    await user.click(screen.getByRole('heading', { name: 'Vínculos' }));
    expect(screen.queryByRole('dialog')).not.toBeNull();
    // Sobre otro nodo, pasa a ese.
    await user.click(nodeButton('DEMO-1'));
    expect(await screen.findByRole('dialog', { name: 'Detalle de DEMO-1' })).toBeTruthy();
    // Fuera de todo, se cierra y el foco no vuelve al nodo.
    await user.click(screen.getByRole('heading', { name: 'Riesgos' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).not.toBe(nodeButton('DEMO-1'));
  });

  it('con una instantánea vieja vuelve a leer de Jira; con una reciente usa la caché', async () => {
    const old = fakeMap({ readAt: minutesAgo(30) });
    const fresh = fakeMap({
      readAt: minutesAgo(0),
      header: { ...fakeMap().header, issues: { done: 2, total: 4 } },
    });
    const fetchMock = await openMap({
      [`GET ${MAP_URL}`]: () => jsonResponse(old),
      [`GET ${MAP_REFRESH_URL}`]: () => jsonResponse(fresh),
    });
    expect(await screen.findByText('2 / 4')).toBeTruthy();
    expect(calls(fetchMock, MAP_URL)).toBe(1);
    expect(calls(fetchMock, MAP_REFRESH_URL)).toBe(1);
  });

  it('con una instantánea reciente no pide la relectura', async () => {
    const fetchMock = await openMap(mapRoute(fakeMap({ readAt: minutesAgo(2) })));
    expect(calls(fetchMock, MAP_URL)).toBe(1);
    expect(calls(fetchMock, MAP_REFRESH_URL)).toBe(0);
  });

  it('el umbral sale de la configuración de la herramienta', async () => {
    const fetchMock = await openMap(
      {
        [`GET ${MAP_URL}`]: () => jsonResponse(fakeMap({ readAt: minutesAgo(2) })),
        [`GET ${MAP_REFRESH_URL}`]: () => jsonResponse(fakeMap()),
      },
      { staleAfterMinutes: 1 },
    );
    await waitFor(() => expect(calls(fetchMock, MAP_REFRESH_URL)).toBe(1));
  });

  it('si la relectura falla sigue mostrando la instantánea y lo avisa', async () => {
    await openMap({
      [`GET ${MAP_URL}`]: () => jsonResponse(fakeMap({ readAt: minutesAgo(30) })),
      [`GET ${MAP_REFRESH_URL}`]: () => apiError(502, 'JIRA_UNAVAILABLE'),
    });
    expect(await screen.findByText(/No se pudo actualizar desde Jira/)).toBeTruthy();
    expect(nodeButton('DEMO-1')).toBeTruthy();
  });

  it('cambiar de sprint pide el mapa de ese sprint', async () => {
    const user = userEvent.setup();
    const other = `/api/tools/sprint_map/maps?repo=octo-ejemplo%2Fdemo&sprint=8`;
    await openMap({
      ...mapRoute(),
      [`GET ${other}`]: () =>
        jsonResponse(
          fakeMap({
            header: {
              ...fakeMap().header,
              sprint: { ...fakeMap().header.sprint, name: 'Sprint 8' },
            },
          }),
        ),
    });
    await user.click(screen.getByRole('button', { name: /^Sprint(?! actual)/ }));
    await user.click(screen.getByRole('option', { name: 'Sprint 8 (próximo)' }));
    expect(await screen.findByRole('heading', { name: 'Sprint 8' })).toBeTruthy();
  });

  it('muestra el error del servicio con un botón para reintentar', async () => {
    const user = userEvent.setup();
    let attempts = 0;
    sprintMapGateway({
      [`GET ${MAP_URL}`]: () =>
        ++attempts === 1 ? apiError(400, 'JIRA_NOT_LINKED') : jsonResponse(fakeMap()),
    });
    renderApp(PATH);
    expect(await screen.findByText('No se pudo cargar el mapa del sprint')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByRole('heading', { name: 'Sprint 7' })).toBeTruthy();
  });

  it('avisa si Jira no respondió y se muestra lo guardado', async () => {
    await openMap(mapRoute(fakeMap({ stale: true, warnings: ['BLOCKER_STATUS_UNKNOWN'] })));
    expect(screen.getByText(/Jira no respondió/)).toBeTruthy();
    expect(screen.getByText(/No se conoce el estado de algún bloqueo/)).toBeTruthy();
  });

  it('el zoom y «Ajustar» cambian la escala del diagrama', async () => {
    const user = userEvent.setup();
    await openMap();
    const scaled = () => nodeButton('DEMO-1').parentElement!.style.transform;
    expect(scaled()).toBe('scale(1)');
    await user.click(screen.getByRole('button', { name: 'Acercar' }));
    expect(scaled()).toBe('scale(1.25)');
    await user.click(screen.getByRole('button', { name: 'Alejar' }));
    await user.click(screen.getByRole('button', { name: 'Alejar' }));
    expect(scaled()).toBe('scale(0.8)');
    await user.click(screen.getByRole('button', { name: 'Ajustar' }));
    expect(scaled()).toBe('scale(1)');
  });

  it('las barras de desplazamiento del mapa solo se ven mientras se mueve el mouse', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      await openMap();
      const scroller = nodeButton('DEMO-1').parentElement!.parentElement!.parentElement!;
      expect(scroller.classList.contains('scrollbar-faded-visible')).toBe(false);
      act(() => {
        fireEvent.mouseMove(scroller);
      });
      expect(scroller.classList.contains('scrollbar-faded-visible')).toBe(true);
      // Sin movimiento, se vuelven a ocultar.
      act(() => {
        vi.advanceTimersByTime(1500);
      });
      expect(scroller.classList.contains('scrollbar-faded-visible')).toBe(false);
      // Al salir del mapa se ocultan enseguida.
      act(() => {
        fireEvent.mouseMove(scroller);
      });
      act(() => {
        fireEvent.mouseLeave(scroller);
      });
      expect(scroller.classList.contains('scrollbar-faded-visible')).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('no consulta a Jira por nada más que lecturas', async () => {
    const user = userEvent.setup();
    const fetchMock = await openMap();
    await user.click(nodeButton('DEMO-2'));
    await screen.findByRole('dialog');
    await act(async () => undefined);
    expect(fetchMock.mock.calls.every(([, init]) => (init?.method ?? 'GET') === 'GET')).toBe(true);
  });
});
