import { compareKeys, type Condensed } from './graph.js';

export interface CriticalPathInput {
  condensed: Condensed;
  weight: (key: string) => number;
  done: (key: string) => boolean;
}

export interface Path {
  /** Componentes recorridas, en orden. */
  components: number[];
  keys: string[];
  total: number;
}

interface Chain {
  components: number[];
  weight: number;
}

function compareLists(a: string[], b: string[]): number {
  for (let i = 0; i < Math.min(a.length, b.length); i += 1) {
    const order = compareKeys(a[i]!, b[i]!);
    if (order !== 0) return order;
  }
  return a.length - b.length;
}

/**
 * La cadena de bloqueos con más trabajo pendiente, a la que se le anteponen las historias
 * terminadas que la bloqueaban (como en el diseño); el total las incluye. Así una cadena ya
 * terminada no le gana a lo que falta. `null` si no queda una cadena de al menos dos historias.
 * En empate, gana la de claves menores.
 */
export function criticalPath({ condensed, weight, done }: CriticalPathInput): Path | null {
  const { members, next, prev } = condensed;
  const keysOf = (chain: number[]) => chain.flatMap((i) => members[i]!);
  const isDone = members.map((keys) => keys.every(done));
  const pendingWeight = members.map((keys) =>
    keys.filter((key) => !done(key)).reduce((sum, key) => sum + weight(key), 0),
  );
  const ownWeight = members.map((keys) => keys.reduce((sum, key) => sum + weight(key), 0));

  /** Más peso; a igual peso, más larga; a igual largo, claves menores. */
  const better = (a: Chain, b: Chain) =>
    b.weight - a.weight ||
    keysOf(b.components).length - keysOf(a.components).length ||
    compareLists(keysOf(a.components), keysOf(b.components));
  const best = (chains: Chain[]): Chain => chains.sort(better)[0] ?? { components: [], weight: 0 };

  // `members` está en orden topológico: hacia atrás se resuelve lo pendiente, hacia adelante lo hecho.
  const pending: Chain[] = [];
  for (let i = members.length - 1; i >= 0; i -= 1) {
    if (isDone[i]) continue;
    const tail = best(next[i]!.filter((n) => !isDone[n]).map((n) => pending[n]!));
    pending[i] = { components: [i, ...tail.components], weight: pendingWeight[i]! + tail.weight };
  }
  const finished: Chain[] = [];
  for (let i = 0; i < members.length; i += 1) {
    if (!isDone[i]) continue;
    const head = best(prev[i]!.filter((p) => isDone[p]).map((p) => finished[p]!));
    finished[i] = { components: [...head.components, i], weight: head.weight + ownWeight[i]! };
  }

  const candidates = pending.flatMap((chain, i) => {
    const head = best(prev[i]!.filter((p) => isDone[p]).map((p) => finished[p]!));
    const components = [...head.components, ...chain.components];
    const keys = keysOf(components);
    if (keys.length < 2) return [];
    return [{ chain, head, components, keys }];
  });
  candidates.sort(
    (a, b) =>
      b.chain.weight - a.chain.weight ||
      keysOf(b.chain.components).length - keysOf(a.chain.components).length ||
      b.head.weight - a.head.weight ||
      compareLists(a.keys, b.keys),
  );

  const found = candidates[0];
  if (!found) return null;
  return {
    components: found.components,
    keys: found.keys,
    total: found.components.reduce((sum, i) => sum + ownWeight[i]!, 0),
  };
}
