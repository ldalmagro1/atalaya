import { act, render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { SprintMap, SprintMapEdge } from '@atalaya/contracts';
import { Diagram } from './Diagram';
import { fakeMap, fakeNode } from './fixtures.test-data';

/** Un sprint sintético: 80 historias en 8 capas, cada una bloqueada por dos de la capa anterior. */
function bigSprint(): SprintMap {
  const layers: string[][] = Array.from({ length: 8 }, () => []);
  const nodes = Array.from({ length: 80 }, (_, index) => {
    const layer = index % 8;
    const key = `DEMO-${index + 1}`;
    layers[layer]!.push(key);
    return fakeNode(key, { layer, order: layers[layer]!.length - 1, blocked: layer > 3 });
  });
  const edges: SprintMapEdge[] = [];
  for (let layer = 1; layer < 8; layer++) {
    layers[layer]!.forEach((key, row) => {
      const before = layers[layer - 1]!;
      for (const from of [before[row]!, before[(row + 1) % before.length]!]) {
        edges.push({ from, to: key, type: 'blocks', critical: row === 0 });
      }
    });
  }
  return fakeMap({ nodes, edges, layers });
}

describe('sprint de 80 historias', () => {
  it('se dibuja y resalta una cadena sin volver a dibujar todo', () => {
    const map = bigSprint();
    const props = {
      map,
      group: 'assignee' as const,
      onGroup: () => undefined,
      highlightNote: null,
      onSelect: () => undefined,
    };
    const start = performance.now();
    const { rerender, container } = render(
      <Diagram {...props} highlight={null} selectedKey={null} />,
    );
    const drawn = performance.now() - start;
    expect(container.querySelectorAll('[data-node-key]')).toHaveLength(80);
    expect(container.querySelectorAll('path[marker-end]')).toHaveLength(map.edges.length);

    const chain = new Set(['DEMO-1', 'DEMO-9', 'DEMO-17']);
    const restart = performance.now();
    act(() => {
      rerender(<Diagram {...props} highlight={chain} selectedKey="DEMO-9" />);
    });
    const highlightedIn = performance.now() - restart;

    // La medición queda en la salida del test; el tope es holgado para no depender de la máquina.
    console.log(
      `sprint de 80 historias, ${map.edges.length} aristas: dibujo ${drawn.toFixed(0)} ms, resaltado ${highlightedIn.toFixed(0)} ms`,
    );
    expect(drawn).toBeLessThan(3000);
    expect(highlightedIn).toBeLessThan(1000);
    expect(container.querySelectorAll('[data-node-key].opacity-35').length).toBe(80 - chain.size);
  });
});
