import { memo, useMemo } from 'react';
import type { SprintMapEdge } from '@atalaya/contracts';
import { edgePaths, type Placed } from './layout';

interface Props {
  edges: SprintMapEdge[];
  positions: Map<string, Placed>;
  highlight: Set<string> | null;
  width: number;
  height: number;
}

const MARKERS = [
  { id: 'edge-arrow', className: 'fill-background-500', size: 8 },
  { id: 'edge-arrow-critical', className: 'fill-accent-600', size: 5 },
];

function DiagramEdgesView({ edges, positions, highlight, width, height }: Props) {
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
        return (
          <path
            key={`${edge.type}:${edge.from}:${edge.to}`}
            d={path}
            className={critical ? 'stroke-accent-600' : 'stroke-background-500'}
            strokeWidth={critical ? 4 : 1.5}
            strokeDasharray={edge.type === 'relates' ? '5 4' : undefined}
            markerEnd={`url(#${critical ? 'edge-arrow-critical' : 'edge-arrow'})`}
            opacity={inChain ? 1 : 0.2}
          />
        );
      })}
    </svg>
  );
}

export const DiagramEdges = memo(DiagramEdgesView);
