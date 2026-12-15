import type { TraceRowStatus } from '@atalaya/contracts';

/** Orden de los botones de estado, como en el diseño. */
export const STATUS_ORDER: TraceRowStatus[] = [
  'covered',
  'untested',
  'in_progress',
  'not_implemented',
  'orphan_code',
];

export const STATUS_LABEL: Record<TraceRowStatus, string> = {
  covered: 'Cubierto',
  untested: 'Sin pruebas',
  in_progress: 'En curso',
  not_implemented: 'Sin implementar',
  orphan_code: 'Código sin User Story',
};

/** Cada estado se distingue por su texto; el relleno y el borde solo lo refuerzan. */
export const STATUS_CLASS: Record<TraceRowStatus, string> = {
  covered: 'border-background-300 bg-accent-100 text-accent-900',
  untested: 'border-text-900 bg-background-200 text-text-900',
  in_progress: 'border-secondary-300 bg-secondary-100 text-secondary-900',
  not_implemented: 'border-background-300 bg-background-50 text-text-900',
  orphan_code: 'border-dashed border-text-600 bg-background-50 text-text-800',
};

export const PILL =
  'inline-flex items-center whitespace-nowrap rounded-xl border px-2 py-0.5 text-sm font-bold';

export function StatusPill({ status }: { status: TraceRowStatus }) {
  return <span className={`${PILL} ${STATUS_CLASS[status]}`}>{STATUS_LABEL[status]}</span>;
}
