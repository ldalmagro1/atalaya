import { memo } from 'react';
import type { SprintMapNode } from '@atalaya/contracts';
import { NODE_HEIGHT, NODE_WIDTH } from './layout';
import type { SprintMapPhase } from '@atalaya/contracts';
import { PHASE_BORDER, PHASE_FILL } from './status';

export type NodeEmphasis = 'normal' | 'dim' | 'selected';

/** «5 pts · Bloqueada · LD»: el estado va siempre en texto, además del fondo y del borde. */
export function nodeSummary(node: SprintMapNode): string {
  const points =
    node.external && node.points === null
      ? 'Fuera del sprint'
      : node.points === null
        ? 'Sin estimar'
        : `${node.points} pts`;
  const status = node.blocked ? 'Bloqueada' : (node.status?.name ?? 'Sin estado');
  const who = node.external
    ? null
    : node.assignee
      ? node.assignee.initials || node.assignee.name
      : 'Sin responsable';
  return [points, status, who].filter(Boolean).join(' · ');
}

/** Ancho y color del borde de un nodo; siempre exactamente uno de cada. */
export function nodeBorder(
  selected: boolean,
  blocked: boolean,
  phase: SprintMapPhase | 'none',
): string {
  if (selected) return 'border-[3px] border-accent-600';
  if (blocked) return 'border-2 border-text-900';
  return `border ${PHASE_BORDER[phase]}`;
}

interface Props {
  node: SprintMapNode;
  x: number;
  y: number;
  emphasis: NodeEmphasis;
  onSelect: (key: string) => void;
}

function DiagramNodeView({ node, x, y, emphasis, onSelect }: Props) {
  const phase = node.phase ?? 'none';
  // Un solo color y un solo ancho de borde: el de seleccionada, el de bloqueada o el del estado.
  const border = nodeBorder(emphasis === 'selected', node.blocked, phase);
  const external = node.external ? 'border-dashed' : '';
  const dim = emphasis === 'dim' ? 'opacity-35' : '';
  return (
    <button
      type="button"
      data-node-key={node.key}
      aria-pressed={emphasis === 'selected'}
      title={node.title ?? node.key}
      onClick={() => onSelect(node.key)}
      style={{ left: x, top: y, width: NODE_WIDTH, height: NODE_HEIGHT }}
      className={`absolute flex flex-col items-start gap-0.5 rounded-xl px-3 py-2 text-left text-sm font-normal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 ${PHASE_FILL[phase]} ${border} ${external} ${dim}`}
    >
      <span className="flex w-full items-center justify-between gap-2">
        <strong className="font-bold">{node.key}</strong>
        {node.cycle !== null && <span className="font-bold">↻ Ciclo</span>}
      </span>
      <span className="w-full truncate">{node.title ?? 'Sin acceso al detalle'}</span>
      <span className="w-full truncate">{nodeSummary(node)}</span>
    </button>
  );
}

/** Los nodos no se vuelven a dibujar al mover el zoom o al resaltar otra cadena si no cambian. */
export const DiagramNode = memo(DiagramNodeView);
