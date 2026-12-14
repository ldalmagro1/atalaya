import type { SprintMap } from '@atalaya/contracts';
import { PHASE_LABEL, PHASE_ORDER } from './status';

/** Cada convención del diagrama, solo si aparece en este sprint. */
export function legendItems(map: SprintMap, pending = false): string[] {
  const phases = PHASE_ORDER.filter((phase) => map.nodes.some((node) => node.phase === phase));
  const items: string[] = [];
  if (phases.length > 0) {
    items.push(`Fondo: estado (${phases.map((phase) => PHASE_LABEL[phase]).join(', ')})`);
  }
  if (map.nodes.some((node) => node.blocked)) items.push('Borde marcado: bloqueada');
  if (map.edges.some((edge) => edge.type === 'blocks')) items.push('Flecha: bloquea a');
  if (map.edges.some((edge) => edge.type === 'relates'))
    items.push('Línea punteada: relacionada con');
  if (map.edges.some((edge) => edge.critical)) items.push('Línea gruesa: camino crítico');
  if (map.nodes.some((node) => node.external)) items.push('Borde punteado: fuera del sprint');
  if (map.cycles.length > 0) items.push('↻ Ciclo: se bloquean entre sí');
  if (pending) items.push('Punteada: cambio pendiente de aplicar');
  return items;
}

export function Legend({ map, pending = false }: { map: SprintMap; pending?: boolean }) {
  const items = legendItems(map, pending);
  if (items.length === 0) return null;
  return (
    <ul
      aria-label="Leyenda del diagrama"
      className="m-0 flex list-none flex-wrap gap-x-4 gap-y-1 border-t border-background-200 px-4 py-3 text-sm text-text-600"
    >
      {items.map((item) => (
        <li key={item}>{item}</li>
      ))}
    </ul>
  );
}
