import { describe, expect, it } from 'vitest';
import { SprintMap, type TaskIssue } from '@atalaya/contracts';
import { buildGraph } from './graph.js';
import { countCrossings } from './layers.js';
import { analyzeSprint } from './map.js';
import { businessDaysLeft, initials, phaseOf } from './progress.js';
import { designSprint, sprint, story } from './test-sprint.js';

const now = new Date(2026, 11, 8, 10);

function analyze(issues: TaskIssue[], threshold = 2, related: TaskIssue[] = []) {
  return analyzeSprint({
    sprint,
    issues,
    related: new Map(related.map((issue) => [issue.key, issue])),
    threshold,
    now,
  });
}

const node = (map: ReturnType<typeof analyze>, key: string) =>
  map.nodes.find((candidate) => candidate.key === key)!;

describe('el sprint del diseño', () => {
  const map = analyze(designSprint);

  it('cumple el contrato', () => {
    expect(() =>
      SprintMap.parse({ ...map, readAt: now.toISOString(), stale: false }),
    ).not.toThrow();
  });

  it('resume el avance y los días hábiles', () => {
    expect(map.header).toMatchObject({
      businessDaysLeft: 5,
      issues: { done: 4, total: 12 },
      points: { done: 23, total: 76 },
      unit: 'points',
    });
  });

  it('arma las cuatro capas', () => {
    expect(map.layers.map((layer) => [...layer].sort())).toEqual([
      ['DEMO-16', 'DEMO-46', 'DEMO-49', 'DEMO-68'],
      ['DEMO-63', 'DEMO-69', 'DEMO-70', 'DEMO-75'],
      ['DEMO-64', 'DEMO-71', 'DEMO-76'],
      ['DEMO-65'],
    ]);
  });

  it('marca el camino crítico, con la historia terminada que lo precede', () => {
    expect(map.criticalPath).toEqual({
      keys: ['DEMO-16', 'DEMO-63', 'DEMO-64', 'DEMO-65'],
      total: 26,
      unit: 'points',
    });
    expect(map.edges.filter((edge) => edge.critical).map((edge) => edge.to)).toEqual([
      'DEMO-63',
      'DEMO-64',
      'DEMO-65',
    ]);
  });

  it('llena el panel de acciones y la recomendación', () => {
    expect(map.actions.blocked.map((entry) => entry.key)).toEqual([
      'DEMO-64',
      'DEMO-65',
      'DEMO-71',
      'DEMO-76',
    ]);
    expect(map.actions.ready).toEqual(['DEMO-69']);
    expect(map.actions.unassigned).toEqual(['DEMO-71']);
    expect(map.actions.unestimated).toEqual([]);
    expect(map.actions.recommendation).toEqual({
      startKey: 'DEMO-69',
      unblockKey: 'DEMO-63',
      unblockCount: 2,
      text: 'Empezar DEMO-69. Terminar DEMO-63 destraba dos historias del camino crítico.',
    });
  });

  it('da la cadena transitiva de una historia', () => {
    expect(node(map, 'DEMO-64').chain).toEqual({
      blockedBy: ['DEMO-16', 'DEMO-46', 'DEMO-63'],
      blocking: ['DEMO-65'],
    });
  });

  it('conserva el estado de Jira y marca aparte la revisión y el bloqueo', () => {
    expect(node(map, 'DEMO-70')).toMatchObject({
      status: { name: 'In Review' },
      phase: 'in_review',
      blocked: false,
    });
    expect(node(map, 'DEMO-71')).toMatchObject({ phase: 'todo', blocked: true, assignee: null });
  });
});

describe('orden dentro de la capa', () => {
  it('reordena para no cruzar las aristas', () => {
    const issues = [
      story('DEMO-1', { blocks: ['DEMO-4'] }),
      story('DEMO-2', { blocks: ['DEMO-3'] }),
      story('DEMO-3'),
      story('DEMO-4'),
    ];
    const map = analyze(issues);
    const graph = buildGraph(
      issues.map((issue) => issue.key),
      [
        ['DEMO-1', 'DEMO-4'],
        ['DEMO-2', 'DEMO-3'],
      ],
    );
    expect(countCrossings(map.layers, graph)).toBe(0);
    expect(node(map, 'DEMO-4').order).toBe(map.layers[1]!.indexOf('DEMO-4'));
  });
});

describe('ciclos', () => {
  const map = analyze([
    story('DEMO-1', { blocks: ['DEMO-2'] }),
    story('DEMO-2', { blocks: ['DEMO-3'] }),
    story('DEMO-3', { blocks: ['DEMO-2', 'DEMO-4'] }),
    story('DEMO-4'),
  ]);

  it('los colapsa en una capa y los marca', () => {
    expect(map.cycles).toEqual([['DEMO-2', 'DEMO-3']]);
    expect(map.risks.cycles).toEqual([['DEMO-2', 'DEMO-3']]);
    expect(map.layers).toEqual([['DEMO-1'], ['DEMO-2', 'DEMO-3'], ['DEMO-4']]);
    expect(node(map, 'DEMO-2').cycle).toBe(0);
    expect(node(map, 'DEMO-4').cycle).toBeNull();
  });

  it('el camino crítico los atraviesa una sola vez', () => {
    expect(map.criticalPath?.keys).toEqual(['DEMO-1', 'DEMO-2', 'DEMO-3', 'DEMO-4']);
  });

  it('un ciclo terminado no es un riesgo', () => {
    const done = analyze([
      story('DEMO-1', { status: 'Done', blocks: ['DEMO-2'] }),
      story('DEMO-2', { status: 'Done', blocks: ['DEMO-1'] }),
    ]);
    expect(done.cycles).toHaveLength(1);
    expect(done.risks.cycles).toEqual([]);
    expect(done.criticalPath).toBeNull();
  });
});

describe('camino crítico', () => {
  it('una cadena terminada y pesada no le gana a lo pendiente', () => {
    const map = analyze([
      story('DEMO-1', { status: 'Done', points: 40, blocks: ['DEMO-2'] }),
      story('DEMO-2', { status: 'Done', points: 40 }),
      story('DEMO-3', { points: 2, blocks: ['DEMO-4'] }),
      story('DEMO-4', { points: 1 }),
    ]);
    expect(map.criticalPath).toMatchObject({ keys: ['DEMO-3', 'DEMO-4'], total: 3 });
  });

  it('una historia sin bloqueos no forma un camino', () => {
    expect(analyze([story('DEMO-1', { points: 13 })]).criticalPath).toBeNull();
  });

  it('sin puntos mide por cantidad, también en el avance', () => {
    const map = analyze([
      story('DEMO-1', { points: null, status: 'Done' }),
      story('DEMO-2', { points: null, blocks: ['DEMO-3'] }),
      story('DEMO-3', { points: null, blocks: ['DEMO-4'] }),
      story('DEMO-4', { points: null }),
      story('DEMO-5', { points: null, blocks: ['DEMO-6'] }),
      story('DEMO-6', { points: null }),
    ]);
    expect(map.criticalPath).toEqual({
      keys: ['DEMO-2', 'DEMO-3', 'DEMO-4'],
      total: 3,
      unit: 'issues',
    });
    expect(map.header).toMatchObject({ points: null, issues: { done: 1, total: 6 } });
    expect(map.actions.unestimated).toEqual([]);
  });
});

describe('cuellos de botella', () => {
  const chain = () => [
    story('DEMO-1', { who: 'Ana', blocks: ['DEMO-2', 'DEMO-3'] }),
    story('DEMO-2', { who: 'Beto', blocks: ['DEMO-4'] }),
    story('DEMO-3', { who: 'Beto' }),
    story('DEMO-4', { who: 'Caro' }),
  ];

  it('avisa por historia y por persona con más de N dependientes', () => {
    expect(analyze(chain()).risks.bottlenecks).toMatchObject([
      { kind: 'issue', key: 'DEMO-1', dependents: ['DEMO-2', 'DEMO-3', 'DEMO-4'] },
      { kind: 'assignee', assignee: { id: 'Ana', initials: 'A' } },
    ]);
  });

  it('con exactamente N no avisa', () => {
    expect(analyze(chain(), 3).risks.bottlenecks).toEqual([]);
  });

  it('una historia terminada corta la dependencia', () => {
    const issues = chain().map((issue) =>
      issue.key === 'DEMO-2'
        ? story('DEMO-2', { status: 'Done', who: 'Beto', blocks: ['DEMO-4'] })
        : issue,
    );
    expect(analyze(issues).risks.bottlenecks).toEqual([]);
  });
});

describe('listas del panel', () => {
  const map = analyze([
    story('DEMO-1', { status: 'Done', blocks: ['DEMO-2'], points: null, who: null }),
    story('DEMO-2'),
    story('DEMO-3', { status: 'In Progress', blocks: ['DEMO-5'] }),
    story('DEMO-4', { blocks: ['DEMO-6'], points: null, who: null }),
    story('DEMO-5'),
    story('DEMO-6'),
    story('DEMO-7', { status: 'In Progress' }),
  ]);

  it('bloqueadas: solo con un bloqueo sin terminar', () => {
    expect(map.actions.blocked).toEqual([
      { key: 'DEMO-5', blockedBy: ['DEMO-3'] },
      { key: 'DEMO-6', blockedBy: ['DEMO-4'] },
    ]);
  });

  it('listas para empezar: pendientes en todo y sin bloqueos', () => {
    expect(map.actions.ready).toEqual(['DEMO-2', 'DEMO-4']);
  });

  it('sin estimar y sin responsable: solo las no terminadas', () => {
    expect(map.actions.unestimated).toEqual(['DEMO-4']);
    expect(map.actions.unassigned).toEqual(['DEMO-4']);
  });

  it('bloqueadas por historias que no empezaron', () => {
    expect(map.risks.blockedByNotStarted).toEqual([{ key: 'DEMO-6', blockedBy: ['DEMO-4'] }]);
  });

  it('recomienda empezar la que está en el camino crítico', () => {
    expect(map.actions.recommendation.startKey).toBe('DEMO-4');
  });

  it('sin nada que hacer lo dice', () => {
    const done = analyze([story('DEMO-1', { status: 'Done' })]);
    expect(done.actions.recommendation).toMatchObject({
      startKey: null,
      unblockKey: null,
      text: 'No hay historias para empezar ni para destrabar.',
    });
  });
});

describe('bloqueos hacia fuera del sprint', () => {
  const issues = [
    story('DEMO-1', { blockedBy: ['DEMO-90', 'OTRO-1'], relates: ['DEMO-91'] }),
    story('DEMO-2', { type: 'subtask' }),
    story('DEMO-3', { type: 'epic' }),
  ];
  const map = analyze(issues, 2, [story('DEMO-90', { points: 3 })]);

  it('aparecen como nodos externos, con o sin datos, y no cuentan en el avance', () => {
    expect(node(map, 'DEMO-90')).toMatchObject({ external: true, title: 'Historia DEMO-90' });
    expect(node(map, 'OTRO-1')).toMatchObject({ external: true, title: null, status: null });
    expect(map.header.issues.total).toBe(1);
    expect(map.actions.blocked).toEqual([{ key: 'DEMO-1', blockedBy: ['DEMO-90', 'OTRO-1'] }]);
    expect(map.criticalPath?.keys).toEqual(['DEMO-90', 'DEMO-1']);
  });

  it('avisa si no sabe el estado de un bloqueo y no pide terminarlo', () => {
    expect(map.warnings).toEqual(['BLOCKER_STATUS_UNKNOWN']);
    const only = analyze([story('DEMO-1', { blockedBy: ['OTRO-1'] })]);
    expect(only.criticalPath?.keys).toEqual(['OTRO-1', 'DEMO-1']);
    expect(only.actions.recommendation.unblockKey).toBeNull();
  });

  it('un bloqueo terminado según el vínculo no frena ni se dibuja', () => {
    const blocked = story('DEMO-1');
    blocked.links = [
      { type: 'is_blocked_by', key: 'OTRO-1', status: { name: 'Done', category: 'done' } },
    ];
    const done = analyze([blocked]);
    expect(done.actions).toMatchObject({ blocked: [], ready: ['DEMO-1'] });
    expect(done.nodes.map((candidate) => candidate.key)).toEqual(['DEMO-1']);
    expect(done.edges).toEqual([]);
    expect(done.criticalPath).toBeNull();
    expect(done.warnings).toEqual([]);
  });

  it('no dibuja lo de fuera que solo espera por el sprint', () => {
    const waiting = analyze([story('DEMO-1', { blocks: ['DEMO-90'] })], 2, [story('DEMO-90')]);
    expect(waiting.nodes.map((candidate) => candidate.key)).toEqual(['DEMO-1']);
    expect(waiting.edges).toEqual([]);
  });

  it('no dibuja un bloqueo de fuera sobre una historia ya terminada', () => {
    const closed = analyze([story('DEMO-1', { status: 'Done', blockedBy: ['DEMO-90'] })], 2, [
      story('DEMO-90'),
    ]);
    expect(closed.nodes.map((candidate) => candidate.key)).toEqual(['DEMO-1']);
  });

  it('conserva el ciclo con una historia de fuera que frena', () => {
    const loop = analyze([story('DEMO-1', { blocks: ['DEMO-90'], blockedBy: ['DEMO-90'] })], 2, [
      story('DEMO-90'),
    ]);
    expect(loop.cycles).toEqual([['DEMO-1', 'DEMO-90']]);
  });

  it('épicas, subtareas y relaciones hacia fuera no son nodos', () => {
    expect(map.nodes.map((candidate) => candidate.key)).toEqual(['DEMO-1', 'DEMO-90', 'OTRO-1']);
  });

  it('relaciona una sola vez cada par del sprint', () => {
    const related = analyze([
      story('DEMO-1', { relates: ['DEMO-2'] }),
      story('DEMO-2', { relates: ['DEMO-1'] }),
    ]);
    expect(related.edges).toEqual([
      { from: 'DEMO-1', to: 'DEMO-2', type: 'relates', critical: false },
    ]);
  });
});

describe('datos del encabezado y del nodo', () => {
  it('cuenta días hábiles según el estado y las fechas del sprint', () => {
    expect(businessDaysLeft(sprint, new Date(2026, 11, 15))).toBe(0);
    expect(businessDaysLeft(sprint, new Date(2026, 10, 25))).toBe(10);
    expect(businessDaysLeft({ ...sprint, state: 'closed' }, now)).toBe(0);
    expect(businessDaysLeft({ ...sprint, endDate: null }, now)).toBeNull();
  });

  it('reconoce la revisión en español e inicia con dos palabras', () => {
    expect(phaseOf({ name: 'En revisión', category: 'in_progress' })).toBe('in_review');
    expect(phaseOf({ name: 'Review', category: 'done' })).toBe('done');
    expect(initials('  ana maría lópez ')).toBe('AM');
    expect(initials('')).toBe('');
  });
});
