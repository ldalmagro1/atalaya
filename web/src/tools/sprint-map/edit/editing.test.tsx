import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  BLOCK_CYCLE,
  defaultRepoConfig,
  JiraConfig,
  type BacklogChange,
  type ChangeOp,
  type Repo,
  type SprintMapChangeRequest,
} from '@atalaya/contracts';
import { apiError, fakeRepo, jsonResponse, renderApp } from '../../../test-gateway';
import {
  API,
  fakeDetail,
  fakeMap,
  MAP_REFRESH_URL,
  MAP_URL,
  REPO,
  sprintMapGateway,
} from '../fixtures.test-data';
import { layoutDiagram } from '../layout';
import { SettingsForm } from '../SettingsForm';
import { Dropdown } from './Dropdown';
import { pendingBlocks, withPending } from './pending';
import { neighbor } from './shortcuts';

afterEach(() => vi.unstubAllGlobals());

const CHANGES = `POST ${API}/changes?${REPO}`;

const change = (
  id: number,
  ops: ChangeOp[],
  patch: Partial<BacklogChange> = {},
): BacklogChange => ({
  id,
  repoId: 1,
  originTool: 'sprint_map',
  title: `Cambio ${id}`,
  summary: null,
  status: 'pending',
  ops,
  results: ops.map(() => ({ status: 'pending' as const })),
  createdAt: '2026-12-13T12:00:00.000Z',
  appliedAt: null,
  undoneAt: null,
  ...patch,
});

const createOp = (sprintId: string): ChangeOp => ({
  type: 'create_issue',
  draft: { type: 'story', summary: 'Historia propuesta' },
  sprintId,
});

const blockOp: ChangeOp = {
  type: 'add_link',
  key: 'DEMO-4',
  link: { type: 'blocks', key: 'DEMO-2' },
};

describe('pendientes sobre el mapa', () => {
  it('dibuja los vínculos y las historias que agregarían los cambios sin aplicar', () => {
    const view = withPending(fakeMap(), [change(1, [createOp('7')]), change(2, [blockOp])]);

    expect(view.count).toBe(2);
    expect(view.edges).toEqual(new Set(['blocks:DEMO-4:DEMO-2']));
    expect(view.map.edges).toHaveLength(fakeMap().edges.length + 1);
    expect([...view.ghosts.values()]).toEqual([1]);
    expect(view.map.layers[0]).toContain('nueva-1-0');
  });

  it('ignora lo que es de otro sprint o de historias que no se dibujan', () => {
    const map = fakeMap();
    const other: ChangeOp = {
      type: 'move_to_backlog',
      keys: ['DEMO-99'],
      before: [{ key: 'DEMO-99', sprintId: null }],
    };
    const view = withPending(map, [change(1, [createOp('99')]), change(2, [other])]);

    expect(view.count).toBe(0);
    expect(view.map).toBe(map);
  });

  it('una historia traída por dos cambios pendientes se dibuja una sola vez', () => {
    const move: ChangeOp = {
      type: 'move_to_sprint',
      sprintId: '7',
      keys: ['DEMO-99'],
      before: [{ key: 'DEMO-99', sprintId: null }],
    };
    const view = withPending(fakeMap(), [change(1, [move]), change(2, [move])]);

    expect(view.map.nodes.filter((node) => node.key === 'DEMO-99')).toHaveLength(1);
    expect(view.count).toBe(2);
  });

  it('lee los bloqueos pendientes en el sentido «bloquea a»', () => {
    const inverse: ChangeOp = {
      type: 'add_link',
      key: 'DEMO-2',
      link: { type: 'is_blocked_by', key: 'OTRO-1' },
    };
    expect(pendingBlocks([change(1, [blockOp, inverse])])).toEqual([
      { from: 'DEMO-4', to: 'DEMO-2' },
      { from: 'OTRO-1', to: 'DEMO-2' },
    ]);
  });

  it('las flechas recorren columnas y filas', () => {
    const { positions } = layoutDiagram(fakeMap(), 'none');
    expect(neighbor(positions, 'DEMO-1', 'ArrowDown')).toBe('DEMO-4');
    expect(neighbor(positions, 'DEMO-4', 'ArrowUp')).toBe('DEMO-1');
    expect(neighbor(positions, 'DEMO-1', 'ArrowRight')).toBe('DEMO-2');
    expect(neighbor(positions, 'DEMO-2', 'ArrowLeft')).toBe('DEMO-1');
    expect(neighbor(positions, 'DEMO-1', 'ArrowLeft')).toBeNull();
  });
});

const PATH = '/repos/1?tool=sprint_map';

const writable = (writeEnabled: boolean): Repo => ({
  ...fakeRepo(),
  config: {
    ...defaultRepoConfig(),
    jira: JiraConfig.parse({ projectKey: 'DEMO', boardId: '1', writeEnabled }),
  },
});

const preview = {
  id: 9,
  repoId: 1,
  originTool: 'sprint_map',
  title: 'Cambio propuesto',
  summary: null,
  status: 'pending',
  ops: [],
  hasConflicts: false,
  writeEnabled: true,
  previewHash: 'a'.repeat(64),
};

interface Options {
  writeEnabled?: boolean;
  changes?: BacklogChange[];
  routes?: Parameters<typeof sprintMapGateway>[0];
}

/** El mapa abierto; `sent` junta los cuerpos que se le pidieron al servicio. */
async function openMap({ writeEnabled = true, changes = [], routes = {} }: Options = {}) {
  const repo = writable(writeEnabled);
  const sent: SprintMapChangeRequest[] = [];
  const fetchMock = sprintMapGateway({
    'GET /api/repos': () => jsonResponse({ repos: [repo] }),
    'GET /api/repos/1': () =>
      jsonResponse({ ...repo, toolsResolved: { sprint_map: { enabled: true, settings: {} } } }),
    [`GET ${MAP_URL}`]: () => jsonResponse(fakeMap()),
    [`GET ${MAP_REFRESH_URL}`]: () => jsonResponse(fakeMap()),
    'GET /api/backlog-changes?repo=1': () => jsonResponse({ changes }),
    'GET /api/backlog-changes/9/preview': () => jsonResponse(preview),
    [`GET ${API}/edit-options?${REPO}`]: () =>
      jsonResponse({
        assignees: [{ id: 'ana', name: 'Ana Pérez', initials: 'AP' }],
        epics: [{ key: 'DEMO-9', title: 'Matriz de trazabilidad' }],
        activeSprint: { id: '7', name: 'Sprint 7' },
        nextSprint: { id: '8', name: 'Sprint 8' },
        warnings: [],
      }),
    [`GET ${API}/issues/DEMO-2/transitions?${REPO}`]: () =>
      jsonResponse({ statuses: [{ name: 'Done', category: 'done' }] }),
    [CHANGES]: (body) => {
      sent.push(body as SprintMapChangeRequest);
      return jsonResponse({ id: 9, reviewUrl: '/repos/1/backlog-changes' }, 201);
    },
    ...routes,
  });
  renderApp(PATH);
  await screen.findByRole('heading', { name: 'Sprint 7' });
  return { sent, fetchMock };
}

const node = (key: string) =>
  document.querySelector<HTMLButtonElement>(`[data-node-key="${key}"]`)!;

const press = (key: string, extra: object = {}) =>
  fireEvent.keyDown(document.body, { key, ...extra });

const reviewDialog = () => screen.findByRole('dialog', { name: 'Revisar cambios en Jira' });

const panelOf = async (key: string) => {
  const panel = await screen.findByRole('dialog', { name: `Detalle de ${key}` });
  await within(panel).findByText(`Título completo de ${key}`);
  return panel;
};

describe('edición desde el mapa', () => {
  it('sin escritura habilitada el mapa es de solo lectura y explica por qué', async () => {
    const { sent } = await openMap({ writeEnabled: false });

    expect(screen.getByText(/la escritura en Jira está deshabilitada/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Nueva historia' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Acciones de DEMO-2' })).toBeNull();
    await userEvent.click(node('DEMO-2'));
    const panel = await panelOf('DEMO-2');
    expect(within(panel).queryByRole('button', { name: 'Editar' })).toBeNull();
    press('2');
    expect(sent).toEqual([]);
  });

  it('los atajos solo actúan con una historia seleccionada', async () => {
    const { sent } = await openMap();

    press('2');
    expect(sent).toEqual([]);
    await userEvent.click(node('DEMO-2'));
    press('4');

    await reviewDialog();
    expect(sent).toEqual([{ action: { type: 'update', key: 'DEMO-2', changes: { points: 5 } } }]);
  });

  it('0 quita la estimación, y con modificadores o sin valor en la escala no hay cambio', async () => {
    const { sent } = await openMap();
    await userEvent.click(node('DEMO-2'));

    press('3', { ctrlKey: true });
    press('9');
    expect(sent).toEqual([]);
    press('0');

    await reviewDialog();
    expect(sent).toEqual([
      { action: { type: 'update', key: 'DEMO-2', changes: { points: null } } },
    ]);
  });

  it('sin historia vecina o desplazando el panel, la flecha no se captura', async () => {
    await openMap();
    await userEvent.click(node('DEMO-1'));
    const panel = await panelOf('DEMO-1');
    const arrow = (target: Element, key: string) => fireEvent.keyDown(target, { key });

    // `fireEvent` devuelve `true` si nadie canceló la tecla.
    expect(arrow(document.body, 'ArrowLeft')).toBe(true);

    Object.defineProperty(panel, 'scrollHeight', { value: 900 });
    Object.defineProperty(panel, 'clientHeight', { value: 300 });
    expect(arrow(panel, 'ArrowDown')).toBe(true);
    expect(arrow(within(panel).getByRole('button', { name: 'Cerrar' }), 'ArrowRight')).toBe(false);
  });

  it('las flechas cambian de historia y A abre el selector de responsable', async () => {
    const { sent } = await openMap();
    await userEvent.click(node('DEMO-1'));

    press('ArrowRight');
    await panelOf('DEMO-2');
    press('a');

    const dialog = await screen.findByRole('dialog', { name: 'Responsable de DEMO-2' });
    // Con el diálogo abierto las teclas ya no son atajos.
    press('3');
    expect(sent).toEqual([]);
    // Arranca en quien la tiene, y sin cambiarlo no hay nada que enviar.
    const current = await within(dialog).findByRole('button', { name: /^Responsable Beto/ });
    const review = within(dialog).getByRole('button', { name: 'Revisar cambio' });
    expect((review as HTMLButtonElement).disabled).toBe(true);
    await userEvent.click(current);
    await userEvent.click(screen.getByRole('option', { name: 'Ana Pérez' }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Revisar cambio' }));
    await reviewDialog();
    expect(sent).toEqual([
      { action: { type: 'update', key: 'DEMO-2', changes: { assigneeId: 'ana' } } },
    ]);
  });

  it('al editar en el panel viaja solo lo cambiado, y escribir no dispara atajos', async () => {
    const user = userEvent.setup();
    const { sent } = await openMap();
    await user.click(node('DEMO-2'));
    const panel = await panelOf('DEMO-2');

    await user.click(within(panel).getByRole('button', { name: 'Editar' }));
    const title = within(panel).getByLabelText('Título');
    await user.clear(title);
    await user.type(title, 'Versión 2');
    expect(sent).toEqual([]);
    await user.click(within(panel).getByRole('button', { name: /^Estado/ }));
    await user.click(await screen.findByRole('option', { name: 'Done' }));
    await user.click(within(panel).getByRole('button', { name: 'Revisar cambio' }));

    await reviewDialog();
    expect(sent).toEqual([
      {
        action: {
          type: 'update',
          key: 'DEMO-2',
          changes: { title: 'Versión 2' },
          status: 'Done',
        },
      },
    ]);
  });

  it('desde el panel quita un bloqueo y mueve la historia', async () => {
    const user = userEvent.setup();
    const { sent } = await openMap();
    await user.click(node('DEMO-2'));
    const panel = await panelOf('DEMO-2');

    await user.click(within(panel).getByRole('button', { name: 'Quitar el bloqueo con DEMO-1' }));
    const dialog = await reviewDialog();
    await user.click(within(dialog).getByRole('button', { name: 'Cerrar' }));
    await user.click(within(panel).getByRole('button', { name: 'Mover al backlog' }));

    await reviewDialog();
    expect(sent.map(({ action }) => action)).toEqual([
      { type: 'remove_link', from: 'DEMO-1', to: 'DEMO-2' },
      { type: 'move', key: 'DEMO-2', destination: 'backlog' },
    ]);
  });

  it('el menú del nodo agrega un bloqueo, y un ciclo se avisa antes de la vista previa', async () => {
    const user = userEvent.setup();
    const bodies: SprintMapChangeRequest[] = [];
    await openMap({
      routes: {
        [CHANGES]: (body) => {
          const request = body as SprintMapChangeRequest;
          bodies.push(request);
          return request.acceptCycle
            ? jsonResponse({ id: 9, reviewUrl: '/x' }, 201)
            : apiError(409, BLOCK_CYCLE);
        },
      },
    });

    await user.click(screen.getByRole('button', { name: 'Acciones de DEMO-3' }));
    await user.click(screen.getByRole('menuitem', { name: 'Agregar bloqueo…' }));
    const form = await screen.findByRole('dialog', { name: 'Agregar bloqueo a DEMO-3' });
    await user.click(within(form).getByRole('button', { name: /^Otra historia/ }));
    await user.click(screen.getByRole('option', { name: /^DEMO-1/ }));
    await user.click(within(form).getByRole('button', { name: 'Revisar cambio' }));

    const warning = await screen.findByRole('dialog', { name: 'Se formaría un ciclo' });
    expect(screen.queryByRole('dialog', { name: 'Revisar cambios en Jira' })).toBeNull();
    await user.click(within(warning).getByRole('button', { name: 'Continuar a la vista previa' }));

    await reviewDialog();
    const action = { type: 'add_link', from: 'DEMO-3', to: 'DEMO-1' };
    expect(bodies).toEqual([
      { action, acceptCycle: false, pendingBlocks: [] },
      { action, acceptCycle: true, pendingBlocks: [] },
    ]);
  });

  it('arrastrar de un nodo a otro propone que el primero bloquea al segundo', async () => {
    const { sent } = await openMap();

    fireEvent.pointerDown(
      screen.getByRole('button', { name: 'Conectar DEMO-4 con otra historia' }),
    );
    fireEvent.pointerUp(node('DEMO-2'));

    await reviewDialog();
    expect(sent[0]!.action).toEqual({ type: 'add_link', from: 'DEMO-4', to: 'DEMO-2' });
  });

  it('un click en una flecha permite quitar ese bloqueo', async () => {
    const { sent } = await openMap();

    fireEvent.click(document.querySelector('[data-edge-hit="blocks:DEMO-1:DEMO-2"]')!);
    expect(screen.getByText('DEMO-1 bloquea a DEMO-2')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Quitar bloqueo' }));

    await reviewDialog();
    expect(sent[0]!.action).toEqual({ type: 'remove_link', from: 'DEMO-1', to: 'DEMO-2' });
  });

  it('crea una historia con sus campos en el sprint actual', async () => {
    const user = userEvent.setup();
    const { sent } = await openMap();

    await user.click(screen.getByRole('button', { name: 'Nueva historia' }));
    const form = await screen.findByRole('dialog', { name: 'Nueva historia' });
    await within(form).findByRole('button', { name: /Sprint actual \(Sprint 7\)/ });
    await user.type(within(form).getByLabelText('Título'), '  Exportar a CSV ');
    await user.type(within(form).getByLabelText('Puntos'), '3');
    await user.click(within(form).getByRole('button', { name: /^Épica/ }));
    await user.click(screen.getByRole('option', { name: /DEMO-9/ }));
    await user.click(within(form).getByRole('button', { name: 'Revisar cambio' }));

    await reviewDialog();
    expect(sent).toEqual([
      {
        action: {
          type: 'create',
          title: 'Exportar a CSV',
          points: 3,
          epicKey: 'DEMO-9',
          destination: 'current',
        },
      },
    ]);
  });

  it('muestra lo pendiente punteado, con la leyenda y el camino para revisarlo', async () => {
    const update: ChangeOp = {
      type: 'update_fields',
      key: 'DEMO-2',
      after: { points: 8 },
      before: { points: 5 },
    };
    const { sent } = await openMap({
      changes: [change(1, [createOp('7')]), change(2, [blockOp]), change(3, [update])],
    });

    expect(await screen.findByText(/Hay 3 cambios sin aplicar/)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Revisar' }).getAttribute('href')).toBe(
      '/repos/1/backlog-changes',
    );
    expect(node('nueva-1-0').textContent).toContain('Historia propuesta');
    expect(node('DEMO-2').className).toContain('border-dashed');
    expect(node('DEMO-2').textContent).toContain('Pendiente');
    expect(
      document
        .querySelector('[data-edge="blocks:DEMO-4:DEMO-2"]')!
        .getAttribute('stroke-dasharray'),
    ).toBe('5 4');
    expect(screen.getByRole('list', { name: 'Leyenda del diagrama' }).textContent).toContain(
      'Punteada: cambio pendiente de aplicar',
    );
    // La historia que todavía no existe abre su cambio, no un detalle.
    fireEvent.click(node('nueva-1-0'));
    expect(sent).toEqual([]);
  });

  it('tras aplicar vuelve a leer el mapa de Jira', async () => {
    const user = userEvent.setup();
    const { fetchMock } = await openMap({
      routes: {
        'POST /api/backlog-changes/9/apply': () =>
          jsonResponse(
            change(9, [blockOp], { status: 'applied', results: [{ status: 'applied' }] }),
          ),
      },
    });
    await user.click(node('DEMO-2'));
    press('1');

    const dialog = await reviewDialog();
    await user.click(
      await within(dialog).findByRole('button', { name: 'Confirmar y aplicar en Jira' }),
    );

    await waitFor(() =>
      expect(fetchMock.mock.calls.some(([url]) => url === MAP_REFRESH_URL)).toBe(true),
    );
  });

  it('si el cambio no se puede preparar, muestra por qué', async () => {
    await openMap({ routes: { [CHANGES]: () => apiError(422, 'NO_CHANGES') } });
    await userEvent.click(node('DEMO-2'));

    press('1');

    expect(await screen.findByText('No se pudo preparar el cambio')).toBeTruthy();
  });

  it('el listado también edita desde el panel', async () => {
    const user = userEvent.setup();
    const listed = fakeDetail('DEMO-2');
    const { sent } = await openMap({
      routes: {
        [`GET ${API}/issues?${REPO}`]: () =>
          jsonResponse({
            issues: [
              {
                key: 'DEMO-2',
                title: listed.issue.summary,
                status: listed.issue.status,
                phase: 'in_progress',
                points: 3,
                assignee: null,
                blocked: false,
              },
            ],
            total: 1,
            page: 1,
            pageSize: 50,
            blockedKeys: [],
            options: { statuses: [], assignees: [], epics: [], sprints: [], labels: [] },
            warnings: [],
            readAt: new Date().toISOString(),
            stale: false,
          }),
      },
    });
    await user.click(screen.getByRole('button', { name: 'Listado' }));
    await waitFor(() => expect(node('DEMO-2')).toBeTruthy());
    await user.click(node('DEMO-2'));
    const panel = await panelOf('DEMO-2');

    await user.click(within(panel).getByRole('button', { name: 'Mover al sprint siguiente' }));

    await reviewDialog();
    expect(sent[0]!.action).toEqual({ type: 'move', key: 'DEMO-2', destination: 'next' });
  });
});

describe('desplegable de los formularios', () => {
  const stories = [
    { value: 'DEMO-1', label: 'DEMO-1', hint: 'Leer el repositorio' },
    { value: 'DEMO-2', label: 'DEMO-2', hint: 'Servicio de la matriz' },
  ];
  const open = async (onChange = vi.fn()) => {
    const user = userEvent.setup();
    render(
      <Dropdown
        label="Otra historia"
        value=""
        options={stories}
        searchable
        customOption={(query) => (/^OTRO-\d+$/.test(query) ? { value: query, label: query } : null)}
        onChange={onChange}
      />,
    );
    await user.click(screen.getByRole('button', { name: /^Otra historia/ }));
    return { user, onChange };
  };

  it('busca por título y Enter elige la primera', async () => {
    const { user, onChange } = await open();
    await user.keyboard('matriz');
    expect(screen.getAllByRole('option')).toHaveLength(1);
    await user.keyboard('{Enter}');
    expect(onChange).toHaveBeenCalledWith('DEMO-2');
    expect(screen.queryByRole('listbox')).toBeNull();
  });

  it('acepta una clave que no está en la lista y Escape la cierra', async () => {
    const { user, onChange } = await open();
    await user.keyboard('OTRO-7');
    expect(screen.getByRole('option').textContent).toBe('OTRO-7');
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe('escala de puntos en la configuración', () => {
  it('entrega la lista, y lo que no son números tal cual para que se rechace', () => {
    const onChange = vi.fn();
    render(<SettingsForm repo={{} as never} settings={{}} onChange={onChange} />);
    const field = screen.getByLabelText('Escala de puntos de los atajos') as HTMLInputElement;
    expect(field.value).toBe('1, 2, 3, 5, 8, 13, 21');

    fireEvent.change(field, { target: { value: '1, 2, 4' } });
    expect(onChange).toHaveBeenLastCalledWith({ pointsScale: [1, 2, 4] });
    fireEvent.change(field, { target: { value: '1, dos' } });
    expect(onChange).toHaveBeenLastCalledWith({ pointsScale: '1, dos' });
  });
});
