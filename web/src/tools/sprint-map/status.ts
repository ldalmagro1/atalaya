import type { SprintMapPhase } from '@atalaya/contracts';

/**
 * Colores por estado. La escala es la del diseño (terminada, en curso, en revisión, pendiente) con
 * los tokens del proyecto; el texto del estado siempre se muestra aparte, así que el color no es
 * lo único que lo distingue.
 */
export const PHASE_FILL: Record<SprintMapPhase | 'none', string> = {
  done: 'bg-accent-100 text-accent-900',
  in_progress: 'bg-secondary-100 text-secondary-900',
  in_review: 'bg-primary-200 text-primary-900',
  todo: 'bg-background-50 text-text-900',
  none: 'bg-background-50 text-text-900',
};

/**
 * El borde de cada estado, aparte del fondo: un elemento lleva UN solo color de borde. Con dos
 * utilidades de color en la misma clase gana la que Tailwind genera después, no la que va después
 * en el atributo, así que el nodo elige uno solo (ver `DiagramNode`).
 */
export const PHASE_BORDER: Record<SprintMapPhase | 'none', string> = {
  done: 'border-background-300',
  in_progress: 'border-secondary-300',
  in_review: 'border-primary-300',
  todo: 'border-background-300',
  none: 'border-background-300',
};

export const PHASE_LABEL: Record<SprintMapPhase, string> = {
  done: 'terminada',
  in_progress: 'en curso',
  in_review: 'en revisión',
  todo: 'pendiente',
};

/** Orden en el que se listan los estados (carriles y leyenda). */
export const PHASE_ORDER: SprintMapPhase[] = ['todo', 'in_progress', 'in_review', 'done'];

/** El estado de un issue que el mapa no conoce, a partir de la categoría de Jira. */
export function phaseOf(status: { name: string; category: string } | null): SprintMapPhase | null {
  if (!status) return null;
  if (status.category === 'done') return 'done';
  if (status.category === 'todo') return 'todo';
  return /review|revisi[oó]n/i.test(status.name) ? 'in_review' : 'in_progress';
}
