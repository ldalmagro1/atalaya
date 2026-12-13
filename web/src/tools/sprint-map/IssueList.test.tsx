import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SprintMapIssueList, SprintMapListItem } from '@atalaya/contracts';
import { apiError, jsonResponse, renderApp } from '../../test-gateway';
import {
  API,
  MAP_URL,
  REPO,
  fakeMap,
  issueUrl,
  minutesAgo,
  sprintMapGateway,
} from './fixtures.test-data';

afterEach(() => vi.unstubAllGlobals());

const LIST_URL = `${API}/issues?${REPO}`;

const item = (key: string, rest: Partial<SprintMapListItem> = {}): SprintMapListItem => ({
  key,
  title: `Historia ${key}`,
  status: { name: 'To Do', category: 'todo' },
  phase: 'todo',
  points: 3,
  assignee: { id: 'ana', name: 'Ana Pérez', initials: 'AP' },
  blocked: false,
  ...rest,
});

const fakeList = (rest: Partial<SprintMapIssueList> = {}): SprintMapIssueList => ({
  issues: [
    item('DEMO-2', { status: { name: 'In Progress', category: 'in_progress' } }),
    item('DEMO-3', { blocked: true, points: null, assignee: null }),
  ],
  total: 30,
  page: 1,
  pageSize: 25,
  options: {
    statuses: ['In Progress', 'To Do'],
    assignees: [{ id: 'ana', name: 'Ana Pérez', initials: 'AP' }],
    epics: [{ key: 'DEMO-9', title: 'Matriz de trazabilidad' }],
    sprints: [fakeMap().header.sprint],
  },
  blockedKeys: ['DEMO-3'],
  warnings: [],
  readAt: minutesAgo(1),
  stale: false,
  ...rest,
});

const listRoute = (query = '', list = fakeList()): Record<string, () => Response> => ({
  [`GET ${LIST_URL}${query}`]: () => jsonResponse(list),
});

async function openList(routes: Record<string, () => Response> = listRoute(), loaded = 'Sprint 7') {
  const user = userEvent.setup();
  const fetchMock = sprintMapGateway({
    [`GET ${MAP_URL}`]: () => jsonResponse(fakeMap()),
    ...routes,
  });
  renderApp('/repos/1?tool=sprint_map');
  // El selector se vuelve a montar cuando llega el mapa: se espera antes de usarlo.
  await screen.findByText(loaded);
  await user.click(screen.getByRole('button', { name: 'Listado' }));
  return { user, fetchMock };
}

const row = (key: string) => screen.getByRole('button', { name: key }).closest('tr')!;
const asked = (fetchMock: ReturnType<typeof sprintMapGateway>, url: string) =>
  fetchMock.mock.calls.filter(([called]) => called === url).length;

describe('listado del proyecto', () => {
  it('cambia de vista y oculta lo que es del sprint', async () => {
    const { user } = await openList();

    await screen.findByRole('table');
    expect(screen.getByRole('button', { name: 'Listado' }).getAttribute('aria-pressed')).toBe(
      'true',
    );
    expect(screen.queryByRole('heading', { name: 'Sprint 7' })).toBeNull();
    expect(screen.queryByLabelText('Qué hacer ahora')).toBeNull();
    expect(screen.getAllByRole('columnheader').map((cell) => cell.textContent)).toEqual([
      'Key',
      'Título',
      'Estado',
      'Responsable',
      'Puntos',
    ]);
    expect(row('DEMO-2').textContent).toContain('In Progress');
    expect(row('DEMO-3').textContent).toContain('Bloqueada');
    expect(row('DEMO-3').textContent).toContain('Sin responsable');

    await user.click(screen.getByRole('button', { name: 'Sprint actual' }));
    expect(await screen.findByRole('heading', { name: 'Sprint 7' })).toBeTruthy();
  });

  it('combina los filtros y la búsqueda en el pedido', async () => {
    const url = '&status=To+Do&unassigned=true';
    const { user, fetchMock } = await openList({
      ...listRoute(),
      ...listRoute('&status=To+Do'),
      ...listRoute(url),
      ...listRoute(`${url}&q=demo-3`, fakeList({ issues: [item('DEMO-3')], total: 1 })),
    });
    await screen.findByRole('table');

    await user.click(screen.getByRole('button', { name: /^Estado/ }));
    await user.click(screen.getByRole('option', { name: 'To Do' }));
    await user.click(screen.getByRole('checkbox', { name: 'Sin responsable' }));
    await user.type(screen.getByRole('searchbox'), 'demo-3');

    await waitFor(() => expect(asked(fetchMock, `${LIST_URL}${url}&q=demo-3`)).toBe(1));
    expect(await screen.findByText(/1 resultado · página 1 de 1/)).toBeTruthy();
    // La búsqueda espera a que se termine de escribir.
    expect(asked(fetchMock, `${LIST_URL}${url}&q=d`)).toBe(0);
  });

  it('pagina y vuelve a la primera página al filtrar', async () => {
    const { user, fetchMock } = await openList({
      ...listRoute(),
      ...listRoute('&page=2', fakeList({ issues: [item('DEMO-40')], page: 2 })),
      ...listRoute('&blocked=true'),
    });
    await screen.findByText(/30 resultados · página 1 de 2/);
    expect(screen.getByRole('button', { name: 'Anterior' })).toHaveProperty('disabled', true);

    await user.click(screen.getByRole('button', { name: 'Siguiente' }));
    expect(await screen.findByRole('button', { name: 'DEMO-40' })).toBeTruthy();

    await user.click(screen.getByRole('checkbox', { name: 'Bloqueadas' }));
    await waitFor(() => expect(asked(fetchMock, `${LIST_URL}&blocked=true`)).toBe(1));
  });

  it('abre el detalle de Jira y al cerrarlo devuelve el foco a la fila', async () => {
    const { user, fetchMock } = await openList();
    await screen.findByRole('table');

    await user.click(screen.getByRole('button', { name: 'DEMO-2' }));
    const panel = await screen.findByRole('dialog', { name: 'Detalle de DEMO-2' });
    expect(await within(panel).findByText('Un servicio.')).toBeTruthy();
    expect(asked(fetchMock, issueUrl('DEMO-2'))).toBe(1);

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'DEMO-2' }));
  });

  it('marca bloqueada en el detalle una historia que no está en la página', async () => {
    const { user } = await openList(listRoute('', fakeList({ blockedKeys: ['DEMO-3'] })));
    await screen.findByRole('table');

    await user.click(screen.getByRole('button', { name: 'DEMO-2' }));
    const panel = await screen.findByRole('dialog', { name: 'Detalle de DEMO-2' });
    // DEMO-3 figura en sus vínculos como bloqueada aunque se filtre o cambie de página.
    expect(await within(panel).findByText('Bloqueada')).toBeTruthy();
  });

  it('deja el foco en el selector al cambiar de vista con el teclado', async () => {
    const { user } = await openList();
    await screen.findByRole('table');
    const pressed = () => screen.getByRole('button', { name: 'Listado' });
    expect(document.activeElement).toBe(pressed());

    screen.getByRole('button', { name: 'Sprint actual' }).focus();
    await user.keyboard('{Enter}');
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Sprint actual' }));
  });

  it('vuelve a leer de Jira si la lectura es vieja y también con «Actualizar»', async () => {
    const { user, fetchMock } = await openList({
      ...listRoute('', fakeList({ readAt: minutesAgo(30) })),
      ...listRoute('&refresh=true'),
    });
    const fresh = `${LIST_URL}&refresh=true`;
    await waitFor(() => expect(asked(fetchMock, fresh)).toBe(1));

    await user.click(screen.getByRole('button', { name: 'Actualizar' }));
    await waitFor(() => expect(asked(fetchMock, fresh)).toBe(2));
  });

  it('avisa lo que quedó incompleto y cuando no hay resultados', async () => {
    await openList(
      listRoute(
        '',
        fakeList({ issues: [], total: 0, stale: true, warnings: ['JIRA_MAX_PAGES_REACHED'] }),
      ),
    );
    expect(await screen.findByText('Nada coincide con los filtros.')).toBeTruthy();
    expect(screen.getByText(/Jira entregó solo una parte/)).toBeTruthy();
    expect(screen.getByText(/Jira no respondió/)).toBeTruthy();
  });

  it('sigue disponible aunque el mapa falle y permite reintentar', async () => {
    const { user, fetchMock } = await openList(
      {
        [`GET ${MAP_URL}`]: () => apiError(404, 'SPRINT_NOT_FOUND'),
        [`GET ${LIST_URL}`]: () => apiError(502, 'JIRA_UNAVAILABLE'),
      },
      'No se pudo cargar el mapa del sprint',
    );
    expect(await screen.findByText('No se pudo cargar el listado')).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Reintentar' }));
    await waitFor(() => expect(asked(fetchMock, LIST_URL)).toBe(2));
  });
});
