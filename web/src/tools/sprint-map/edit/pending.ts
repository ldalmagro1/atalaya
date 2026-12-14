import type { BacklogChange, SprintMap, SprintMapEdge, SprintMapNode } from '@atalaya/contracts';

/** Lo pendiente de aplicar, puesto sobre el mapa para dibujarlo distinto (ATAL-78). */
export interface PendingView {
  /** El mapa más lo que un cambio pendiente agregaría: vínculos e historias nuevas. */
  map: SprintMap;
  /** Aristas pendientes, con el id de `edgeId`. */
  edges: Set<string>;
  /** Historias con algún cambio pendiente. */
  nodes: Set<string>;
  /** Historias que todavía no están en el sprint, con el cambio que las trae. */
  ghosts: Map<string, number>;
  /** Cuántos cambios pendientes tocan este sprint. */
  count: number;
}

export const edgeId = (edge: { type: string; from: string; to: string }) =>
  `${edge.type}:${edge.from}:${edge.to}`;

/** Los bloqueos que agregan los cambios pendientes, en el sentido «from bloquea a to». */
export function pendingBlocks(changes: BacklogChange[]): { from: string; to: string }[] {
  return changes.flatMap((change) =>
    change.ops.flatMap((op) => {
      if (op.type !== 'add_link') return [];
      if (op.link.type === 'blocks') return [{ from: op.key, to: op.link.key }];
      if (op.link.type === 'is_blocked_by') return [{ from: op.link.key, to: op.key }];
      return [];
    }),
  );
}

const ghostNode = (
  key: string,
  title: string,
  points: number | null,
  order: number,
): SprintMapNode => ({
  key,
  title,
  url: null,
  status: null,
  external: false,
  phase: null,
  points,
  assignee: null,
  epic: null,
  blocked: false,
  layer: 0,
  order,
  cycle: null,
  chain: { blockedBy: [], blocking: [] },
});

export function withPending(map: SprintMap, changes: BacklogChange[]): PendingView {
  const drawn = new Set(map.nodes.map((node) => node.key));
  const existing = new Set(map.edges.map(edgeId));
  const sprintId = map.header.sprint.id;
  const edges = new Set<string>();
  const nodes = new Set<string>();
  const ghosts = new Map<string, number>();
  const added: SprintMapEdge[] = [];
  const extra: SprintMapNode[] = [];
  let count = 0;

  const first = map.layers[0]?.length ?? 0;
  const addGhost = (key: string, title: string, points: number | null, change: number) => {
    // Dos pendientes pueden traer la misma historia: se dibuja una sola vez.
    const known = ghosts.has(key);
    ghosts.set(key, change);
    if (!known) extra.push(ghostNode(key, title, points, first + extra.length));
  };
  const touch = (keys: string[]) => {
    const shown = keys.filter((key) => drawn.has(key));
    shown.forEach((key) => nodes.add(key));
    return shown.length > 0;
  };

  for (const change of changes) {
    let affects = false;
    change.ops.forEach((op, index) => {
      switch (op.type) {
        case 'create_issue':
          if (op.sprintId === sprintId) {
            const key = `nueva-${change.id}-${index}`;
            addGhost(key, op.draft.summary, op.draft.points ?? null, change.id);
            affects = true;
          }
          break;
        case 'add_link':
        case 'remove_link': {
          if (op.link.type !== 'blocks' && op.link.type !== 'is_blocked_by') {
            affects = touch([op.key]) || affects;
            break;
          }
          const [from, to] =
            op.link.type === 'blocks' ? [op.key, op.link.key] : [op.link.key, op.key];
          const edge: SprintMapEdge = { from, to, type: 'blocks', critical: false };
          if (!drawn.has(from) || !drawn.has(to)) {
            affects = touch([from, to]) || affects;
            break;
          }
          const id = edgeId(edge);
          if (op.type === 'add_link' && !existing.has(id)) {
            added.push(edge);
            existing.add(id);
          }
          if (existing.has(id)) edges.add(id);
          affects = true;
          break;
        }
        case 'move_to_sprint':
          if (op.sprintId === sprintId) {
            for (const key of op.keys.filter((moved) => !drawn.has(moved))) {
              addGhost(key, key, null, change.id);
              affects = true;
            }
          }
          affects = touch(op.keys) || affects;
          break;
        case 'move_to_backlog':
          affects = touch(op.keys) || affects;
          break;
        default:
          affects = touch([op.key]) || affects;
      }
    });
    if (affects) count += 1;
  }

  if (added.length === 0 && extra.length === 0) return { map, edges, nodes, ghosts, count };
  const [head = [], ...rest] = map.layers;
  return {
    map: {
      ...map,
      nodes: [...map.nodes, ...extra],
      edges: [...map.edges, ...added],
      layers:
        extra.length > 0 ? [[...head, ...extra.map((node) => node.key)], ...rest] : map.layers,
    },
    edges,
    nodes,
    ghosts,
    count,
  };
}
