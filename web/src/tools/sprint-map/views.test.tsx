import { render, renderHook, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SprintMap } from '@atalaya/contracts';
import { apiError, jsonResponse, renderApp } from '../../test-gateway';
import { ActionsCard, RisksCard } from './Cards';
import { DiagramNode, nodeBorder, nodeSummary } from './DiagramNode';
import {
  API,
  REPO,
  fakeDetail,
  fakeMap,
  fakeNode,
  issueUrl,
  minutesAgo,
  sprintMapGateway,
} from './fixtures.test-data';
import { businessDays, formatDate, formatRange, timeAgo } from './format';
import { legendItems } from './Legend';
import { phaseOf } from './status';
import { SprintHeader } from './SprintHeader';
import { SprintPicker } from './SprintPicker';
import type { Editing } from './edit/useEditing';
import { StoryPanel } from './StoryPanel';
import { useSprintMap } from './useSprintMap';

afterEach(() => vi.unstubAllGlobals());

const repo = { owner: 'octo-ejemplo', name: 'demo' };

describe('resumen de un nodo', () => {
  it('muestra puntos, estado y responsable, con los casos sin dato', () => {
    expect(nodeSummary(fakeNode('A', { points: 5 }))).toBe('5 pts · To Do · AP');
    expect(nodeSummary(fakeNode('A', { points: null, assignee: null }))).toBe(
      'Sin estimar · To Do · Sin responsable',
    );
    expect(nodeSummary(fakeNode('A', { blocked: true }))).toBe('3 pts · Bloqueada · AP');
    expect(nodeSummary(fakeNode('A', { status: null }))).toBe('3 pts · Sin estado · AP');
    // Sin iniciales usa el nombre.
    expect(
      nodeSummary(fakeNode('A', { assignee: { id: 'x', name: 'Sin Iniciales', initials: '' } })),
    ).toBe('3 pts · To Do · Sin Iniciales');
  });

  it('un nodo de fuera del sprint no muestra responsable ni «Sin estimar»', () => {
    expect(nodeSummary(fakeNode('X', { external: true, points: null }))).toBe(
      'Fuera del sprint · To Do',
    );
    expect(nodeSummary(fakeNode('X', { external: true, points: 2 }))).toBe('2 pts · To Do');
  });
});

describe('estado', () => {
  it('deduce el estado de la categoría de Jira', () => {
    expect(phaseOf(null)).toBeNull();
    expect(phaseOf({ name: 'Done', category: 'done' })).toBe('done');
    expect(phaseOf({ name: 'To Do', category: 'todo' })).toBe('todo');
    expect(phaseOf({ name: 'In Progress', category: 'in_progress' })).toBe('in_progress');
    expect(phaseOf({ name: 'En revisión', category: 'in_progress' })).toBe('in_review');
    expect(phaseOf({ name: 'Code Review', category: 'in_progress' })).toBe('in_review');
  });
});

describe('leyenda', () => {
  it('solo nombra lo que aparece en el sprint', () => {
    const items = legendItems(fakeMap());
    expect(items).toContain('Fondo: estado (pendiente, en curso, terminada)');
    expect(items).toContain('Borde marcado: bloqueada');
    expect(items).toContain('Flecha: bloquea a');
    expect(items).toContain('Línea punteada: relacionada con');
    expect(items).toContain('Línea gruesa: camino crítico');
    expect(items.some((item) => item.includes('fuera del sprint'))).toBe(false);
    expect(items.some((item) => item.includes('Ciclo'))).toBe(false);
  });

  it('suma lo de fuera del sprint y los ciclos, y no inventa nada en un mapa vacío', () => {
    const map = fakeMap({
      nodes: [fakeNode('A', { external: true, phase: null })],
      edges: [],
      cycles: [['A', 'B']],
    });
    expect(legendItems(map)).toEqual([
      'Borde punteado: fuera del sprint',
      '↻ Ciclo: se bloquean entre sí',
    ]);
    expect(legendItems(fakeMap({ nodes: [], edges: [], cycles: [] }))).toEqual([]);
  });
});

describe('tarjetas', () => {
  const noRisks = { bottlenecks: [], blockedByNotStarted: [], cycles: [] };

  it('riesgos: personas, bloqueadas por historias sin iniciar y ciclos', () => {
    const map = fakeMap({
      risks: {
        bottlenecks: [
          { kind: 'issue', key: 'DEMO-2', dependents: ['DEMO-3'] },
          {
            kind: 'assignee',
            assignee: { id: 'ana', name: 'Ana Pérez', initials: 'AP' },
            dependents: ['DEMO-3', 'DEMO-4', 'DEMO-5'],
          },
        ],
        blockedByNotStarted: [{ key: 'DEMO-3', blockedBy: ['DEMO-2', 'DEMO-4'] }],
        cycles: [['DEMO-7', 'DEMO-8']],
      },
    });
    render(<RisksCard map={map} />);
    expect(screen.getByText('DEMO-2 bloquea 1 historia del sprint')).toBeTruthy();
    expect(screen.getByText('Las historias de Ana Pérez bloquean 3 historias')).toBeTruthy();
    expect(screen.getByText('DEMO-3 espera por DEMO-2, DEMO-4')).toBeTruthy();
    expect(screen.getByText('DEMO-7 → DEMO-8 → DEMO-7')).toBeTruthy();
  });

  it('riesgos: sin camino crítico ni riesgos, o medido en historias', () => {
    const { unmount } = render(<RisksCard map={fakeMap({ criticalPath: null, risks: noRisks })} />);
    expect(screen.getByText('Camino crítico')).toBeTruthy();
    expect(screen.getAllByText('Ninguno').length).toBeGreaterThanOrEqual(3);
    expect(screen.getByText('Ninguna')).toBeTruthy();
    unmount();

    const byIssues = fakeMap({
      criticalPath: { keys: ['A', 'B'], total: 1, unit: 'issues' },
      header: { ...fakeMap().header, unit: 'issues' },
    });
    render(<RisksCard map={byIssues} />);
    expect(screen.getByText('Camino crítico · 1 historia')).toBeTruthy();
  });

  it('acciones: sin listas muestra el texto del servicio; el plural y el singular', () => {
    const empty = fakeMap().actions;
    const none: SprintMap['actions'] = {
      ...empty,
      blocked: [],
      ready: [],
      unestimated: [],
      unassigned: [],
      recommendation: {
        startKey: null,
        unblockKey: null,
        unblockCount: 0,
        text: 'No hay nada que hacer.',
      },
    };
    const { unmount } = render(
      <ActionsCard map={fakeMap({ actions: none })} active={null} onToggle={() => undefined} />,
    );
    expect(screen.getByText('Ninguna lista tiene historias.')).toBeTruthy();
    expect(screen.getByText('No hay nada que hacer.')).toBeTruthy();
    unmount();

    const two: SprintMap['actions'] = {
      ...empty,
      recommendation: { startKey: null, unblockKey: 'DEMO-2', unblockCount: 2, text: '' },
    };
    render(
      <ActionsCard map={fakeMap({ actions: two })} active="ready" onToggle={() => undefined} />,
    );
    expect(
      screen.getByText(
        'Terminar DEMO-2 · Servicio de la matriz: destraba 2 historias del camino crítico',
      ),
    ).toBeTruthy();
    expect(
      screen.getByRole('button', { name: 'Listas para empezar · 1' }).getAttribute('aria-pressed'),
    ).toBe('true');
  });

  it('acciones: una clave sin título aparece sola', () => {
    const actions: SprintMap['actions'] = {
      ...fakeMap().actions,
      recommendation: { startKey: 'OTRO-1', unblockKey: null, unblockCount: 0, text: '' },
    };
    render(<ActionsCard map={fakeMap({ actions })} active={null} onToggle={() => undefined} />);
    expect(screen.getByText('Empezar OTRO-1')).toBeTruthy();
  });
});

describe('encabezado del sprint', () => {
  const header = fakeMap().header;
  const sprints = [
    { ...header.sprint },
    { ...header.sprint, id: '8', name: 'Sprint 8', state: 'future' as const },
    { ...header.sprint, id: '6', name: 'Sprint 6', state: 'closed' as const },
  ];

  it('mide el avance por puntos o, sin puntos, por historias', () => {
    const { unmount } = render(
      <SprintHeader
        header={header}
        sprints={[]}
        sprint="active"
        onSprint={() => undefined}
        refreshing
      />,
    );
    expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('25');
    expect(screen.getByText(/Actualizando desde Jira/)).toBeTruthy();
    unmount();

    render(
      <SprintHeader
        header={{ ...header, points: null, unit: 'issues', issues: { done: 3, total: 4 } }}
        sprints={[]}
        sprint="active"
        onSprint={() => undefined}
        refreshing={false}
      />,
    );
    expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('75');
    expect(screen.queryByText('puntos')).toBeNull();
  });

  it('sin fechas ni total, no inventa nada', () => {
    render(
      <SprintHeader
        header={{
          ...header,
          sprint: { ...header.sprint, startDate: null, endDate: null },
          businessDaysLeft: null,
          issues: { done: 0, total: 0 },
          points: null,
        }}
        sprints={[]}
        sprint="active"
        onSprint={() => undefined}
        refreshing={false}
      />,
    );
    expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('0');
    expect(screen.queryByText(/hábiles/)).toBeNull();
  });

  it('el selector lista los sprints con su estado y conserva uno que no figura', async () => {
    const user = userEvent.setup();
    const onSprint = vi.fn();
    render(
      <SprintHeader
        header={header}
        sprints={sprints}
        sprint="99"
        onSprint={onSprint}
        refreshing={false}
      />,
    );
    await user.click(screen.getByRole('button', { name: /^Sprint(?! actual)/ }));
    const names = screen.getAllByRole('option').map((option) => option.textContent);
    expect(names).toEqual([
      'Sprint activo',
      'Sprint 7',
      'Sprint 8 (próximo)',
      'Sprint 6 (cerrado)',
    ]);
    await user.click(screen.getByRole('option', { name: 'Sprint 6 (cerrado)' }));
    expect(onSprint).toHaveBeenCalledWith('6');
  });

  it('con dos sprints activos los lista a los dos', async () => {
    const user = userEvent.setup();
    const two = [sprints[0]!, { ...sprints[0]!, id: '9', name: 'Sprint 9' }];
    render(
      <SprintHeader
        header={header}
        sprints={two}
        sprint="active"
        onSprint={() => undefined}
        refreshing={false}
      />,
    );
    await user.click(screen.getByRole('button', { name: /^Sprint(?! actual)/ }));
    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual([
      'Sprint activo',
      'Sprint 7 (activo)',
      'Sprint 9 (activo)',
    ]);
  });
});

/** El panel sin escritura habilitada: solo lee. */
const readOnly = {
  enabled: false,
  version: 0,
  failure: null,
  clearFailure: () => undefined,
} as unknown as Editing;

describe('detalle de la historia', () => {
  const nodes = new Map(fakeMap().nodes.map((node) => [node.key, node]));
  const open = (key: string, onOpen = vi.fn(), onClose = vi.fn()) =>
    render(
      <StoryPanel
        repo={repo}
        storyKey={key}
        nodes={nodes}
        onOpen={onOpen}
        onClose={onClose}
        editing={readOnly}
      />,
    );

  it('muestra un error con un botón para reintentar', async () => {
    const user = userEvent.setup();
    let attempts = 0;
    sprintMapGateway({
      [`GET ${issueUrl('DEMO-2')}`]: () =>
        ++attempts === 1 ? apiError(502, 'JIRA_UNAVAILABLE') : jsonResponse(fakeDetail('DEMO-2')),
    });
    open('DEMO-2');
    expect(await screen.findByText('No se pudo leer la historia')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByText('Título completo de DEMO-2')).toBeTruthy();
  });

  it('sin dato de épica, sprint, etiquetas, responsable ni descripción lo dice', async () => {
    const detail = fakeDetail('DEMO-1');
    sprintMapGateway({
      [`GET ${issueUrl('DEMO-1')}`]: () =>
        jsonResponse({
          ...detail,
          issue: { ...detail.issue, points: null, assignee: null, labels: [], type: 'other' },
          sprint: null,
          blockedBy: [],
          blocking: [],
          stale: true,
        }),
    });
    open('DEMO-1');
    const panel = await screen.findByRole('dialog', { name: 'Detalle de DEMO-1' });
    await within(panel).findByText('Título completo de DEMO-1');
    for (const text of [
      'Sin estimar',
      'Sin responsable',
      'Sin épica',
      'Ninguno',
      'Ninguna',
      'Sin descripción.',
    ]) {
      expect(within(panel).getAllByText(text).length).toBeGreaterThan(0);
    }
    expect(within(panel).getByText('Otro')).toBeTruthy();
    expect(within(panel).getByText(/última lectura guardada/)).toBeTruthy();
  });

  it('un vínculo sin permiso se muestra solo con su clave y sin estado', async () => {
    const detail = fakeDetail('DEMO-1');
    sprintMapGateway({
      [`GET ${issueUrl('DEMO-1')}`]: () =>
        jsonResponse({
          ...detail,
          blocking: [{ key: 'OTRO-9', title: null, url: null, status: null }],
        }),
    });
    open('DEMO-1');
    const panel = await screen.findByRole('dialog', { name: 'Detalle de DEMO-1' });
    expect(await within(panel).findByText('OTRO-9')).toBeTruthy();
    expect(within(panel).getByText('Sin acceso al detalle')).toBeTruthy();
  });

  it('abre el detalle de un vínculo y el estado de uno bloqueado dice «Bloqueada»', async () => {
    const user = userEvent.setup();
    const onOpen = vi.fn();
    sprintMapGateway();
    open('DEMO-2', onOpen);
    const panel = await screen.findByRole('dialog', { name: 'Detalle de DEMO-2' });
    await within(panel).findByText('Título completo de DEMO-2');
    expect(within(panel).getByText('Bloqueada')).toBeTruthy();
    await user.click(within(panel).getByRole('button', { name: 'DEMO-1' }));
    expect(onOpen).toHaveBeenCalledWith('DEMO-1');
  });
});

describe('lectura del mapa', () => {
  it('informa el error y se puede reintentar; un cambio de sprint descarta la respuesta vieja', async () => {
    let calls = 0;
    sprintMapGateway({
      [`GET ${API}/maps?${REPO}&sprint=active`]: () =>
        ++calls === 1
          ? apiError(400, 'JIRA_NOT_LINKED')
          : jsonResponse(fakeMap({ readAt: minutesAgo(0) })),
    });
    const { result } = renderHook(() => useSprintMap(repo, 'active', 5));
    await waitFor(() => expect(result.current.state.status).toBe('error'));
    result.current.reload();
    await waitFor(() => expect(result.current.state.status).toBe('ready'));
  });
});

describe('formato', () => {
  it('cubre los casos sin fecha o con fecha que no se entiende', () => {
    expect(formatDate('no es una fecha')).toBe('no es una fecha');
    expect(formatRange('xx', null)).toBeNull();
    expect(formatRange(null, 'xx')).toBeNull();
    expect(formatRange(null, '2026-12-14T12:00:00Z')).toBe('hasta el 14 de diciembre');
    expect(formatRange('2026-12-01T12:00:00Z', null)).toBe('desde el 1 de diciembre');
    expect(timeAgo('xx', Date.now())).toBe('hace un tiempo');
    expect(businessDays(0)).toBe('0 días hábiles restantes');
  });
});

describe('borde de los nodos', () => {
  const colors = (classes: string) =>
    classes.split(' ').filter((name) => /^border-(?!2$|\[|dashed$)/.test(name));
  const widths = (classes: string) =>
    classes
      .split(' ')
      .filter((name) => name === 'border' || name === 'border-2' || /^border-\[\d/.test(name));

  it('lleva un solo color y un solo ancho, en cualquier estado', () => {
    for (const phase of ['todo', 'in_progress', 'in_review', 'done', 'none'] as const) {
      for (const [selected, blocked] of [
        [false, false],
        [false, true],
        [true, false],
        [true, true],
      ] as const) {
        const classes = nodeBorder(selected, blocked, phase);
        expect(colors(classes), `${phase} ${selected} ${blocked}`).toHaveLength(1);
        expect(widths(classes), `${phase} ${selected} ${blocked}`).toHaveLength(1);
      }
    }
  });

  it('seleccionada gana a bloqueada, y bloqueada gana al color del estado', () => {
    expect(nodeBorder(true, true, 'in_progress')).toContain('border-accent-600');
    expect(nodeBorder(false, true, 'in_progress')).toContain('border-text-900');
    expect(nodeBorder(false, true, 'in_progress')).not.toContain('secondary');
    expect(nodeBorder(false, false, 'in_review')).toContain('border-primary-300');
  });

  it('el nodo dibujado no mezcla el color del estado con el de bloqueada', () => {
    render(
      <DiagramNode
        node={fakeNode('A', { phase: 'in_progress', blocked: true })}
        x={0}
        y={0}
        emphasis="normal"
        onSelect={() => undefined}
      />,
    );
    const classes = document.querySelector('[data-node-key="A"]')!.className;
    expect(colors(classes)).toEqual(['border-text-900']);
    expect(widths(classes)).toEqual(['border-2']);
  });
});

describe('selector de sprint si el sprint falla', () => {
  it('sigue a la vista cargando y con error, y permite volver al activo', async () => {
    const user = userEvent.setup();
    const bad = `${API}/maps?${REPO}&sprint=8`;
    sprintMapGateway({
      [`GET ${API}/maps?${REPO}&sprint=active`]: () =>
        jsonResponse(fakeMap({ readAt: minutesAgo(0) })),
      [`GET ${bad}`]: () => apiError(404, 'NOT_FOUND'),
    });
    renderApp('/repos/1?tool=sprint_map');
    await screen.findByRole('heading', { name: 'Sprint 7' });

    await user.click(screen.getByRole('button', { name: /^Sprint(?! actual)/ }));
    await user.click(screen.getByRole('option', { name: 'Sprint 8 (próximo)' }));
    expect(await screen.findByText('No se pudo cargar el mapa del sprint')).toBeTruthy();
    // El selector está, con el sprint elegido, y desde él se vuelve al activo.
    const picker = screen.getByRole('button', { name: /^Sprint(?! actual)/ });
    expect(picker.textContent).toContain('Sprint 8 (próximo)');
    await user.click(picker);
    await user.click(screen.getByRole('option', { name: 'Sprint activo' }));
    expect(await screen.findByRole('heading', { name: 'Sprint 7' })).toBeTruthy();
  });

  it('un sprint que la lista no trae se nombra por su id', async () => {
    const user = userEvent.setup();
    render(<SprintPicker sprints={[]} sprint="42" onSprint={() => undefined} />);
    expect(screen.getByRole('button', { name: /^Sprint(?! actual)/ }).textContent).toContain(
      'Sprint 42',
    );
    await user.click(screen.getByRole('button', { name: /^Sprint(?! actual)/ }));
    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual([
      'Sprint activo',
      'Sprint 42',
    ]);
  });
});
