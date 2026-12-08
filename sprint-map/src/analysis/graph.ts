/**
 * Grafo de bloqueos: una arista `[a, b]` dice que `a` bloquea a `b`. Los ciclos se colapsan en
 * componentes para poder ordenar y medir caminos.
 */

export type Edge = readonly [from: string, to: string];

/** Orden natural de claves: `ATAL-9` va antes que `ATAL-16`. */
export function compareKeys(a: string, b: string): number {
  return a.localeCompare(b, 'en', { numeric: true });
}

export type Adjacency = Map<string, string[]>;

export interface Graph {
  keys: string[];
  next: Adjacency;
  prev: Adjacency;
}

export function buildGraph(keys: string[], edges: Edge[]): Graph {
  const sorted = [...keys].sort(compareKeys);
  const next: Adjacency = new Map(sorted.map((key) => [key, []]));
  const prev: Adjacency = new Map(sorted.map((key) => [key, []]));
  for (const [from, to] of edges) {
    if (!next.get(from)!.includes(to)) next.get(from)!.push(to);
    if (!prev.get(to)!.includes(from)) prev.get(to)!.push(from);
  }
  for (const list of [...next.values(), ...prev.values()]) list.sort(compareKeys);
  return { keys: sorted, next, prev };
}

/** Todo lo alcanzable desde `start`, sin incluirlo. `through` limita por dónde se sigue. */
export function reachable(
  adjacency: Adjacency,
  start: string,
  through: (key: string) => boolean = () => true,
): string[] {
  const seen = new Set<string>();
  const pending = [start];
  while (pending.length > 0) {
    for (const key of adjacency.get(pending.pop()!) ?? []) {
      if (seen.has(key) || !through(key)) continue;
      seen.add(key);
      pending.push(key);
    }
  }
  seen.delete(start);
  return [...seen].sort(compareKeys);
}

/** Componentes fuertemente conexas (Tarjan), en orden topológico: las que bloquean, primero. */
export function components(graph: Graph): string[][] {
  const index = new Map<string, number>();
  const low = new Map<string, number>();
  const stack: string[] = [];
  const stacked = new Set<string>();
  const found: string[][] = [];

  const visit = (key: string): void => {
    index.set(key, index.size);
    low.set(key, index.get(key)!);
    stack.push(key);
    stacked.add(key);
    for (const to of graph.next.get(key)!) {
      if (!index.has(to)) {
        visit(to);
        low.set(key, Math.min(low.get(key)!, low.get(to)!));
      } else if (stacked.has(to)) {
        low.set(key, Math.min(low.get(key)!, index.get(to)!));
      }
    }
    if (low.get(key) !== index.get(key)) return;
    const component = stack.splice(stack.indexOf(key));
    for (const member of component) stacked.delete(member);
    found.push(component.sort(compareKeys));
  };

  for (const key of graph.keys) if (!index.has(key)) visit(key);
  return found.reverse();
}

export interface Condensed {
  /** En orden topológico. */
  members: string[][];
  componentOf: Map<string, number>;
  next: number[][];
  prev: number[][];
}

export function condense(graph: Graph): Condensed {
  const members = components(graph);
  const componentOf = new Map(members.flatMap((keys, i) => keys.map((key) => [key, i] as const)));
  const next = members.map(() => new Set<number>());
  const prev = members.map(() => new Set<number>());
  for (const [from, targets] of graph.next) {
    for (const to of targets) {
      const a = componentOf.get(from)!;
      const b = componentOf.get(to)!;
      if (a === b) continue;
      next[a]!.add(b);
      prev[b]!.add(a);
    }
  }
  return { members, componentOf, next: next.map((s) => [...s]), prev: prev.map((s) => [...s]) };
}
