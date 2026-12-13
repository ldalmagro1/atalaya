import type { SprintMap, SprintMapNode } from '@atalaya/contracts';
import { PHASE_ORDER } from './status';

export type GroupBy = 'none' | 'assignee' | 'epic' | 'status';

export const GROUP_LABELS: Record<GroupBy, string> = {
  none: 'Sin carriles',
  assignee: 'Responsable',
  epic: 'Épica',
  status: 'Estado',
};

export const NODE_WIDTH = 180;
export const NODE_HEIGHT = 80;
const GAP_X = 60;
const GAP_Y = 40;
const PAD = 4;
/** Alto del título de cada columna y de cada carril. */
const TITLE = 32;

export interface Placed {
  x: number;
  y: number;
}

export interface Column {
  layer: number;
  x: number;
  title: string;
}

export interface Lane {
  id: string;
  title: string;
  y: number;
  height: number;
}

export interface DiagramLayout {
  width: number;
  height: number;
  columns: Column[];
  lanes: Lane[];
  positions: Map<string, Placed>;
}

interface LaneKey {
  id: string;
  title: string;
  /** Para ordenar: los que no tienen valor van al final. */
  sort: string;
}

function laneKey(node: SprintMapNode, group: Exclude<GroupBy, 'none'>): LaneKey {
  switch (group) {
    case 'assignee':
      return node.assignee
        ? { id: node.assignee.id, title: node.assignee.name, sort: `0${node.assignee.name}` }
        : { id: '', title: 'Sin responsable', sort: '1' };
    case 'epic':
      return node.epic
        ? {
            id: node.epic.key,
            title: node.epic.title ? `${node.epic.key} · ${node.epic.title}` : node.epic.key,
            sort: `0${node.epic.key}`,
          }
        : { id: '', title: 'Sin épica', sort: '1' };
    case 'status': {
      const name = node.status?.name ?? '';
      if (!name) return { id: '', title: 'Sin estado', sort: '9' };
      const rank = node.phase === null ? 8 : PHASE_ORDER.indexOf(node.phase);
      return { id: name, title: name, sort: `${rank}${name}` };
    }
  }
}

const columnTitle = (layer: number) =>
  layer === 0 ? 'Capa 1 · sin bloqueos' : `Capa ${layer + 1}`;

/**
 * Posiciona cada historia: una columna por capa, en el orden que calculó el servicio, y, si se
 * agrupa, un carril por valor con tantas filas como necesite su capa más llena.
 */
export function layoutDiagram(map: SprintMap, group: GroupBy): DiagramLayout {
  const byKey = new Map(map.nodes.map((node) => [node.key, node]));
  const layers = map.layers.length;
  const width = PAD * 2 + layers * NODE_WIDTH + Math.max(layers - 1, 0) * GAP_X;
  const columns = map.layers.map((_, layer) => ({
    layer,
    x: PAD + layer * (NODE_WIDTH + GAP_X),
    title: columnTitle(layer),
  }));
  const positions = new Map<string, Placed>();
  const rowY = (top: number, row: number) => top + row * (NODE_HEIGHT + GAP_Y);

  if (group === 'none') {
    let rows = 0;
    map.layers.forEach((keys, layer) => {
      rows = Math.max(rows, keys.length);
      keys.forEach((key, row) => {
        positions.set(key, { x: columns[layer]!.x, y: rowY(TITLE, row) });
      });
    });
    // Una flecha que salta columnas puede rodear por debajo de la última fila.
    const layerOf = new Map(map.nodes.map((node) => [node.key, node.layer]));
    const jumps = map.edges.some(
      (edge) => (layerOf.get(edge.to) ?? 0) - (layerOf.get(edge.from) ?? 0) > 1,
    );
    const height = rowY(TITLE, rows) - GAP_Y + PAD + (jumps ? GAP_Y / 2 : 0);
    return { width, height, columns, lanes: [], positions };
  }

  const lanes = new Map<string, { key: LaneKey; cells: string[][] }>();
  map.layers.forEach((keys, layer) => {
    for (const key of keys) {
      const node = byKey.get(key);
      if (!node) continue;
      const lane = laneKey(node, group);
      const entry = lanes.get(lane.id) ?? { key: lane, cells: map.layers.map(() => []) };
      entry.cells[layer]!.push(key);
      lanes.set(lane.id, entry);
    }
  });

  const placed: Lane[] = [];
  let top = TITLE;
  [...lanes.values()]
    .sort((a, b) => a.key.sort.localeCompare(b.key.sort, 'es'))
    .forEach(({ key, cells }) => {
      const rows = Math.max(1, ...cells.map((cell) => cell.length));
      const height = TITLE + rows * NODE_HEIGHT + (rows - 1) * GAP_Y + GAP_Y / 2;
      cells.forEach((cell, layer) =>
        cell.forEach((nodeKey, row) =>
          positions.set(nodeKey, { x: columns[layer]!.x, y: rowY(top + TITLE, row) }),
        ),
      );
      placed.push({ id: key.id, title: key.title, y: top, height });
      top += height;
    });
  return { width, height: top + PAD, columns, lanes: placed, positions };
}

/** Separación entre flechas que comparten el costado de un nodo. */
const ANCHOR_STEP = 14;
/** Separación entre los carriles verticales de un mismo hueco entre columnas. */
const LANE_STEP = 10;
const CORNER = 8;
/** Separación entre las flechas que rodean historias por el mismo hueco entre filas. */
const DETOUR_STEP = 8;

/**
 * Trazo de una arista en ángulo recto con esquinas redondeadas: sale en horizontal por la derecha
 * del origen, sube o baja por su carril dentro del hueco entre columnas y entra en horizontal por
 * la izquierda del destino. `fromShift` y `toShift` separan las flechas que comparten costado, y
 * `laneShift` mueve el carril vertical respecto del centro del hueco. Si el destino no está a la
 * derecha del origen, vale una curva. Con `detourY` la flecha rodea las historias de las columnas
 * que salta: baja o sube en el primer hueco, cruza a esa altura y entra desde el último.
 */
export function edgePath(
  from: Placed,
  to: Placed,
  fromShift = 0,
  toShift = 0,
  laneShift = 0,
  detourY: number | null = null,
): string {
  const x1 = from.x + NODE_WIDTH;
  const y1 = from.y + NODE_HEIGHT / 2 + fromShift;
  const x2 = to.x;
  const y2 = to.y + NODE_HEIGHT / 2 + toShift;
  if (x2 <= x1) {
    const reach = 50;
    return `M ${x1} ${y1} C ${x1 + reach} ${y1}, ${x2 - reach} ${y2}, ${x2} ${y2}`;
  }
  const xm = x2 - GAP_X / 2 + laneShift;
  if (detourY !== null) {
    const first = x1 + GAP_X / 2 + fromShift / 2;
    return [`M ${x1} ${y1}`, ...turn(first, y1, detourY), ...turn(xm, detourY, y2), `H ${x2}`].join(
      ' ',
    );
  }
  if (Math.abs(y2 - y1) < 1) return `M ${x1} ${y1} H ${x2}`;
  return [`M ${x1} ${y1}`, ...turn(xm, y1, y2), `H ${x2}`].join(' ');
}

/** Llega en horizontal hasta `x`, baja o sube de `fromY` a `toY` y vuelve a quedar en horizontal. */
function turn(x: number, fromY: number, toY: number): string[] {
  const dy = toY > fromY ? 1 : -1;
  const r = Math.min(CORNER, Math.abs(toY - fromY) / 2);
  return [
    `H ${x - r}`,
    `Q ${x} ${fromY} ${x} ${fromY + dy * r}`,
    `V ${toY - dy * r}`,
    `Q ${x} ${toY} ${x + r} ${toY}`,
  ];
}

/**
 * A qué altura rodear: `null` si la salida horizontal no pisa ninguna historia de las columnas que
 * salta. Si pisa alguna, el hueco entre filas libre en todas ellas y más cercano a la flecha.
 */
function detourFor(from: Placed, to: Placed, positions: Map<string, Placed>): number | null {
  const between = [...positions.values()].filter((node) => node.x > from.x && node.x < to.x);
  const hits = (y: number) => between.some((node) => y >= node.y && y <= node.y + NODE_HEIGHT);
  const start = from.y + NODE_HEIGHT / 2;
  if (!hits(start)) return null;
  const end = to.y + NODE_HEIGHT / 2;
  const length = (y: number) => Math.abs(y - start) + Math.abs(y - end);
  // Primero los huecos de abajo: arriba de la primera fila están los títulos de las columnas.
  const gaps = [
    ...between.map((node) => node.y + NODE_HEIGHT + GAP_Y / 2),
    ...between.map((node) => node.y - GAP_Y / 2).filter((y) => y > TITLE),
  ].filter((y) => !hits(y));
  return gaps.sort((a, b) => length(a) - length(b))[0] ?? null;
}

/** Reparte los puntos de unión de un costado: centrados, en el orden de los extremos opuestos. */
function spread(edges: { id: number; other: number }[]): Map<number, number> {
  const shifts = new Map<number, number>();
  const step = Math.min(ANCHOR_STEP, (NODE_HEIGHT - 24) / Math.max(edges.length - 1, 1));
  [...edges]
    .sort((a, b) => a.other - b.other || a.id - b.id)
    .forEach(({ id }, index) => shifts.set(id, (index - (edges.length - 1) / 2) * step));
  return shifts;
}

/**
 * Carriles verticales de las aristas que llegan a una misma columna, de izquierda a derecha. Las
 * que bajan van primero, con la que sale más abajo más a la izquierda; después las que suben, con
 * la que sale más abajo más a la derecha. Así las salidas horizontales no cruzan los carriles.
 */
function lanes(edges: { id: number; fromY: number; toY: number }[]): Map<number, number> {
  const down = edges.filter((edge) => edge.toY >= edge.fromY);
  const up = edges.filter((edge) => edge.toY < edge.fromY);
  const ordered = [
    ...down.sort((a, b) => b.fromY - a.fromY || b.toY - a.toY || a.id - b.id),
    ...up.sort((a, b) => a.fromY - b.fromY || a.toY - b.toY || a.id - b.id),
  ];
  const step = Math.min(LANE_STEP, (GAP_X - 2 * CORNER) / Math.max(ordered.length - 1, 1));
  return new Map(
    ordered.map(({ id }, index) => [id, (index - (ordered.length - 1) / 2) * step] as const),
  );
}

/**
 * El trazo de cada arista, en el orden de `edges`. Las que salen del mismo nodo, o llegan al mismo
 * nodo, se separan en su costado, y las que comparten hueco entre columnas usan carriles distintos,
 * para que no se encimen las flechas ni sus puntas.
 */
export function edgePaths(
  edges: { from: string; to: string }[],
  positions: Map<string, Placed>,
): (string | null)[] {
  const outgoing = new Map<string, { id: number; other: number }[]>();
  const incoming = new Map<string, { id: number; other: number }[]>();
  const columns = new Map<number, { id: number; fromY: number; toY: number }[]>();
  const detours = new Map<number, number>();
  const shared = new Map<number, number>();
  edges.forEach((edge, id) => {
    const from = positions.get(edge.from);
    const to = positions.get(edge.to);
    if (!from || !to) return;
    const gap = detourFor(from, to, positions);
    if (gap !== null) {
      // Las que rodean por el mismo hueco no se enciman: 0, 8, -8, 16, -16.
      const used = shared.get(gap) ?? 0;
      shared.set(gap, used + 1);
      const step = Math.ceil((used % 5) / 2) * (used % 2 === 1 ? 1 : -1);
      detours.set(id, gap + step * DETOUR_STEP);
    }
    // Para ordenar los costados, la que rodea cuenta como si fuera hacia el hueco.
    const around = gap === null ? null : gap - NODE_HEIGHT / 2;
    outgoing.set(edge.from, [...(outgoing.get(edge.from) ?? []), { id, other: around ?? to.y }]);
    incoming.set(edge.to, [...(incoming.get(edge.to) ?? []), { id, other: around ?? from.y }]);
    columns.set(to.x, [...(columns.get(to.x) ?? []), { id, fromY: around ?? from.y, toY: to.y }]);
  });
  const out = new Map<number, number>();
  const into = new Map<number, number>();
  const lane = new Map<number, number>();
  outgoing.forEach((group) => spread(group).forEach((shift, id) => out.set(id, shift)));
  incoming.forEach((group) => spread(group).forEach((shift, id) => into.set(id, shift)));
  columns.forEach((group) => lanes(group).forEach((shift, id) => lane.set(id, shift)));
  return edges.map((edge, id) => {
    const from = positions.get(edge.from);
    const to = positions.get(edge.to);
    return from && to
      ? edgePath(
          from,
          to,
          out.get(id) ?? 0,
          into.get(id) ?? 0,
          lane.get(id) ?? 0,
          detours.get(id) ?? null,
        )
      : null;
  });
}
