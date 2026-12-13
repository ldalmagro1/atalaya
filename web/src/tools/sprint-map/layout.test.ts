import { describe, expect, it } from 'vitest';
import { fakeMap, fakeNode } from './fixtures.test-data';
import { edgePath, edgePaths, layoutDiagram, NODE_HEIGHT, NODE_WIDTH } from './layout';
import { chainOf, highlighted } from './highlight';
import { businessDays, formatRange, isOlderThan, timeAgo } from './format';

describe('layoutDiagram', () => {
  it('pone una columna por capa y las historias de cada capa una bajo otra', () => {
    const layout = layoutDiagram(fakeMap(), 'none');
    expect(layout.columns.map((column) => column.title)).toEqual([
      'Capa 1 · sin bloqueos',
      'Capa 2',
      'Capa 3',
    ]);
    const one = layout.positions.get('DEMO-1')!;
    const four = layout.positions.get('DEMO-4')!;
    expect(four.x).toBe(one.x);
    expect(four.y).toBeGreaterThan(one.y + NODE_HEIGHT);
    expect(layout.positions.get('DEMO-2')!.x).toBeGreaterThan(one.x + NODE_WIDTH);
    expect(layout.lanes).toEqual([]);
  });

  it('no superpone dos historias en ningún agrupado', () => {
    for (const group of ['none', 'assignee', 'epic', 'status'] as const) {
      const placed = [...layoutDiagram(fakeMap(), group).positions.values()];
      for (const [index, a] of placed.entries()) {
        for (const b of placed.slice(index + 1)) {
          const overlap = Math.abs(a.x - b.x) < NODE_WIDTH && Math.abs(a.y - b.y) < NODE_HEIGHT;
          expect(overlap, group).toBe(false);
        }
      }
    }
  });

  it('agrupa por responsable con «Sin responsable» al final', () => {
    const layout = layoutDiagram(fakeMap(), 'assignee');
    expect(layout.lanes.map((lane) => lane.title)).toEqual([
      'Ana Pérez',
      'Beto Gómez',
      'Sin responsable',
    ]);
    const lane = layout.lanes[2]!;
    const four = layout.positions.get('DEMO-4')!;
    expect(four.y).toBeGreaterThan(lane.y);
    expect(four.y + NODE_HEIGHT).toBeLessThanOrEqual(lane.y + lane.height);
  });

  it('agrupa por épica y por estado', () => {
    const map = fakeMap();
    map.nodes[0] = fakeNode('DEMO-1', {
      ...map.nodes[0]!,
      epic: { key: 'DEMO-9', title: 'Matriz', url: null, status: null },
    });
    expect(layoutDiagram(map, 'epic').lanes.map((lane) => lane.title)).toEqual([
      'DEMO-9 · Matriz',
      'Sin épica',
    ]);
    // Pendientes primero y terminadas al final.
    expect(layoutDiagram(fakeMap(), 'status').lanes.map((lane) => lane.title)).toEqual([
      'To Do',
      'In Progress',
      'Done',
    ]);
  });

  it('el alto de la última carril alcanza para sus historias', () => {
    const layout = layoutDiagram(fakeMap(), 'none');
    const lowest = Math.max(...[...layout.positions.values()].map((place) => place.y));
    expect(layout.height).toBeGreaterThanOrEqual(lowest + NODE_HEIGHT);
  });

  it('una arista sale por la derecha del origen y entra por la izquierda del destino', () => {
    const path = edgePath({ x: 0, y: 0 }, { x: 240, y: 120 });
    expect(path.startsWith(`M ${NODE_WIDTH} ${NODE_HEIGHT / 2}`)).toBe(true);
    // Entra en horizontal por la izquierda del destino, a la altura de su centro.
    expect(path.endsWith('H 240')).toBe(true);
    expect(path).toContain(`${120 + NODE_HEIGHT / 2 - 8}`);
  });

  it('una arista a la misma altura es una recta', () => {
    expect(edgePath({ x: 0, y: 0 }, { x: 240, y: 0 })).toBe(`M ${NODE_WIDTH} 40 H 240`);
  });

  it('si el destino no está a la derecha, cae a una curva', () => {
    expect(edgePath({ x: 240, y: 0 }, { x: 0, y: 120 })).toContain(' C ');
  });
});

describe('edgePaths', () => {
  const positions = new Map([
    ['A', { x: 0, y: 0 }],
    ['B', { x: 0, y: 120 }],
    ['C', { x: 240, y: 60 }],
  ]);
  const endY = (path: string | null | undefined) => Number(/Q \S+ (\S+) \S+ \S+ H/.exec(path!)![1]);
  const startY = (path: string | null | undefined) => Number(path!.split(' ')[2]);

  it('separa las flechas que llegan al mismo nodo, para que no se encimen las puntas', () => {
    const [a, b] = edgePaths(
      [
        { from: 'A', to: 'C' },
        { from: 'B', to: 'C' },
      ],
      positions,
    );
    expect(endY(a)).not.toBe(endY(b));
    // El orden sigue al de los orígenes: la de arriba llega más arriba.
    expect(endY(a)).toBeLessThan(endY(b));
  });

  it('separa las que salen del mismo nodo y deja centrada la que va sola', () => {
    const [toC, toB] = edgePaths(
      [
        { from: 'A', to: 'C' },
        { from: 'A', to: 'B' },
      ],
      positions,
    );
    expect(startY(toC)).not.toBe(startY(toB));
    const [alone] = edgePaths([{ from: 'A', to: 'C' }], positions);
    expect(startY(alone)).toBe(NODE_HEIGHT / 2);
  });

  const verticalX = (path: string | null | undefined) =>
    Number(path!.match(/ V /) ? /Q (\S+) /.exec(path!)![1] : NaN);

  it('las que comparten hueco usan carriles verticales distintos', () => {
    const many = new Map([
      ['A', { x: 0, y: 0 }],
      ['B', { x: 0, y: 120 }],
      ['C', { x: 0, y: 240 }],
      ['X', { x: 240, y: 60 }],
      ['Y', { x: 240, y: 180 }],
    ]);
    const paths = edgePaths(
      [
        { from: 'A', to: 'Y' },
        { from: 'B', to: 'X' },
        { from: 'C', to: 'X' },
        { from: 'A', to: 'X' },
      ],
      many,
    );
    const xs = paths.map(verticalX);
    expect(new Set(xs).size).toBe(xs.length);
  });

  it('ignora una arista cuyo extremo no se dibuja', () => {
    expect(edgePaths([{ from: 'A', to: 'Z' }], positions)).toEqual([null]);
  });
});

describe('resaltado', () => {
  it('la cadena incluye la historia, lo que la bloquea y lo que espera por ella', () => {
    const map = fakeMap();
    const two = map.nodes.find((node) => node.key === 'DEMO-2')!;
    expect([...chainOf(two)].sort()).toEqual(['DEMO-1', 'DEMO-2', 'DEMO-3']);
    expect(highlighted(map, { kind: 'story', key: 'DEMO-2' })?.has('DEMO-4')).toBe(false);
  });

  it('una lista resalta sus historias y sin foco no se resalta nada', () => {
    const map = fakeMap();
    expect([...highlighted(map, { kind: 'list', list: 'blocked' })!]).toEqual(['DEMO-3']);
    expect(highlighted(map, null)).toBeNull();
    // Una historia que el mapa no dibuja no resalta nada.
    expect(highlighted(map, { kind: 'story', key: 'OTRO-1' })).toBeNull();
  });
});

describe('formato', () => {
  const now = Date.parse('2026-12-09T12:00:00Z');
  it('decide si una lectura es vieja', () => {
    expect(isOlderThan('2026-12-09T11:56:00Z', 5, now)).toBe(false);
    expect(isOlderThan('2026-12-09T11:54:00Z', 5, now)).toBe(true);
    expect(isOlderThan('no es una fecha', 5, now)).toBe(true);
  });

  it('dice hace cuánto se leyó', () => {
    expect(timeAgo('2026-12-09T11:59:40Z', now)).toBe('hace menos de un minuto');
    expect(timeAgo('2026-12-09T11:59:00Z', now)).toBe('hace 1 minuto');
    expect(timeAgo('2026-12-09T09:00:00Z', now)).toBe('hace 3 horas');
    expect(timeAgo('2026-12-07T12:00:00Z', now)).toBe('hace 2 días');
  });

  it('formatea el rango de fechas y los días hábiles', () => {
    expect(formatRange('2026-12-01T12:00:00Z', '2026-12-14T12:00:00Z')).toBe(
      '1 al 14 de diciembre',
    );
    expect(formatRange('2026-11-28T12:00:00Z', '2026-12-11T12:00:00Z')).toBe('28 nov al 11 dic');
    expect(formatRange(null, null)).toBeNull();
    expect(businessDays(1)).toBe('1 día hábil restante');
    expect(businessDays(5)).toBe('5 días hábiles restantes');
  });
});

describe('flechas que saltan columnas', () => {
  const row = new Map([
    ['A', { x: 0, y: 32 }],
    ['B', { x: 240, y: 32 }],
    ['C', { x: 480, y: 32 }],
  ]);
  const jump = [{ from: 'A', to: 'C' }];
  /** Las alturas de los tramos horizontales que cruzan la columna del medio. */
  const crossing = (path: string) => Number(/V \S+ Q \S+ (\S+) /.exec(path)![1]);

  it('rodea por debajo la historia que tiene en el medio', () => {
    const [path] = edgePaths(jump, row);
    expect(crossing(path!)).toBeGreaterThan(32 + NODE_HEIGHT);
    expect(path!.endsWith('H 480')).toBe(true);
  });

  it('va derecho si en el medio no hay nada a su altura', () => {
    const free = new Map(row).set('B', { x: 240, y: 152 });
    expect(edgePaths(jump, free)[0]).toBe(`M ${NODE_WIDTH} 72 H 480`);
  });

  it('dos que rodean por el mismo hueco no se enciman', () => {
    const [first, second] = edgePaths([...jump, ...jump], row);
    expect(crossing(first!)).not.toBe(crossing(second!));
  });
});
