import { memo, useMemo } from 'react';
import type { SprintMapEdge } from '@atalaya/contracts';
import { edgeId } from './edit/pending';
import { edgePaths, type Placed } from './layout';

interface Props {
  edges: SprintMapEdge[];
  positions: Map<string, Placed>;
  highlight: Set<string> | null;
  width: number;
  height: number;
  /** Aristas con un cambio sin aplicar. */
  pending?: Set<string> | undefined;
  selected?: string | null;
  /** Con edición, los bloqueos se pueden elegir con un click para quitarlos. */
  onSelect?: ((edge: SprintMapEdge) => void) | undefined;
}

const MARKERS = [
  { id: 'edge-arrow', className: 'fill-background-500', size: 8 },
  { id: 'edge-arrow-critical', className: 'fill-accent-600', size: 5 },
  { id: 'edge-arrow-pending', className: 'fill-primary-600', size: 7 },
];

function DiagramEdgesView({
  edges,
  positions,
  highlight,
  width,
  height,
  pending,
  selected,
  onSelect,
}: Props) {
  const paths = useMemo(() => edgePaths(edges, positions), [edges, positions]);
  return (
    <svg
      width={width}
      height={height}
      aria-hidden="true"
      className="pointer-events-none absolute left-0 top-0"
      fill="none"
    >
      <defs>
        {MARKERS.map(({ id, className, size }) => (
          <marker
            key={id}
            id={id}
            viewBox="0 0 8 8"
            refX="7"
            refY="4"
            markerWidth={size}
            markerHeight={size}
            orient="auto"
          >
            <path d="M0 0 L8 4 L0 8 Z" className={className} />
          </marker>
        ))}
      </defs>
      {edges.map((edge, index) => {
        const path = paths[index];
        if (!path) return null;
        const inChain = highlight === null || (highlight.has(edge.from) && highlight.has(edge.to));
        const critical = edge.critical && edge.type === 'blocks';
        const id = edgeId(edge);
        const waiting = pending?.has(id) === true;
        const chosen = selected === id;
        const style = chosen
          ? { stroke: 'stroke-accent-600', width: 4, marker: 'edge-arrow-critical' }
          : waiting
            ? { stroke: 'stroke-primary-600', width: 2, marker: 'edge-arrow-pending' }
            : critical
              ? { stroke: 'stroke-accent-600', width: 4, marker: 'edge-arrow-critical' }
              : { stroke: 'stroke-background-500', width: 1.5, marker: 'edge-arrow' };
        return (
          <g key={id}>
            <path
              d={path}
              data-edge={id}
              className={style.stroke}
              strokeWidth={style.width}
              strokeDasharray={waiting || edge.type === 'relates' ? '5 4' : undefined}
              markerEnd={`url(#${style.marker})`}
              opacity={inChain ? 1 : 0.2}
            />
            {onSelect && edge.type === 'blocks' && (
              // Una franja ancha e invisible: la línea sola es demasiado fina para atinarle.
              <path
                d={path}
                data-keep-detail
                data-edge-hit={id}
                stroke="transparent"
                strokeWidth={12}
                className="pointer-events-auto cursor-pointer"
                style={{ pointerEvents: 'stroke' }}
                onClick={() => onSelect(edge)}
              />
            )}
          </g>
        );
      })}
    </svg>
  );
}

export const DiagramEdges = memo(DiagramEdgesView);
