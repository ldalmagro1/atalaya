import { compareKeys, type Condensed, type Graph } from './graph.js';

const SWEEPS = 8;

/**
 * Capa de cada componente: 0 sin bloqueos; si no, una más que la más profunda que la bloquea.
 * Las historias de un ciclo comparten capa.
 */
export function assignLayers(condensed: Condensed): Map<string, number> {
  const depth: number[] = [];
  condensed.members.forEach((_, i) => {
    depth[i] = Math.max(-1, ...condensed.prev[i]!.map((p) => depth[p]!)) + 1;
  });
  return new Map(
    condensed.members.flatMap((keys, i) => keys.map((key) => [key, depth[i]!] as const)),
  );
}

/** Cruces entre aristas que salen de capas iguales y llegan a capas iguales. */
export function countCrossings(layers: string[][], graph: Graph): number {
  const place = new Map(
    layers.flatMap((keys, layer) => keys.map((key, order) => [key, { layer, order }] as const)),
  );
  const edges = [...graph.next].flatMap(([from, targets]) =>
    targets.map((to) => [place.get(from)!, place.get(to)!] as const),
  );
  let crossings = 0;
  edges.forEach(([a, b], i) => {
    for (const [c, d] of edges.slice(i + 1)) {
      if (
        a.layer === c.layer &&
        b.layer === d.layer &&
        (a.order - c.order) * (b.order - d.order) < 0
      )
        crossings += 1;
    }
  });
  return crossings;
}

/**
 * Orden dentro de cada capa por baricentro: cada historia se acerca al promedio de sus vecinas,
 * barriendo en ambos sentidos, y se conserva el orden con menos cruces. Se parte del de claves.
 */
export function orderLayers(layerOf: Map<string, number>, graph: Graph): string[][] {
  const layers: string[][] = [];
  for (const key of graph.keys) (layers[layerOf.get(key)!] ??= []).push(key);

  let best = layers.map((keys) => [...keys]);
  let bestCrossings = countCrossings(best, graph);
  for (let sweep = 0; sweep < SWEEPS && bestCrossings > 0; sweep += 1) {
    const down = sweep % 2 === 0;
    const neighbours = down ? graph.prev : graph.next;
    const order = down ? [...layers.keys()] : [...layers.keys()].reverse();
    for (const i of order) {
      const position = new Map(layers.flatMap((keys) => keys.map((key, n) => [key, n] as const)));
      const weight = new Map(
        layers[i]!.map((key) => {
          const near = neighbours.get(key)!.filter((other) => layerOf.get(other) !== i);
          const sum = near.reduce((total, other) => total + position.get(other)!, 0);
          return [key, near.length > 0 ? sum / near.length : position.get(key)!];
        }),
      );
      layers[i]!.sort((a, b) => weight.get(a)! - weight.get(b)! || compareKeys(a, b));
    }
    const crossings = countCrossings(layers, graph);
    if (crossings < bestCrossings) {
      best = layers.map((keys) => [...keys]);
      bestCrossings = crossings;
    }
  }
  return best;
}
