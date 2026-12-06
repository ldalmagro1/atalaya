import type { ChangeOp, ChangeStatus, OpResultStatus } from '@atalaya/contracts';
import type { BadgeVariant } from './Badge';

export const STATUS_LABEL: Record<ChangeStatus, { text: string; variant: BadgeVariant }> = {
  pending: { text: 'Pendiente', variant: 'neutral' },
  applying: { text: 'Aplicando', variant: 'neutral' },
  applied: { text: 'Aplicado', variant: 'success' },
  partially_applied: { text: 'Aplicado Parcialmente', variant: 'minor' },
  failed: { text: 'Falló', variant: 'error' },
  undone: { text: 'Deshecho', variant: 'nit' },
  discarded: { text: 'Descartado', variant: 'nit' },
};

export const RESULT_LABEL: Record<OpResultStatus, { text: string; variant: BadgeVariant }> = {
  pending: { text: 'Pendiente', variant: 'neutral' },
  applied: { text: 'Aplicada', variant: 'success' },
  failed: { text: 'Falló', variant: 'error' },
  skipped: { text: 'No se intentó', variant: 'nit' },
  unconfirmed: { text: 'Sin confirmar', variant: 'minor' },
  undone: { text: 'Deshecha', variant: 'nit' },
  undo_failed: { text: 'No se pudo deshacer', variant: 'error' },
  not_undoable: { text: 'No se deshace', variant: 'minor' },
};

const FIELD_NAMES: Record<string, string> = {
  summary: 'título',
  description: 'descripción',
  points: 'puntos',
  assigneeId: 'responsable',
  labels: 'etiquetas',
};

/** Una línea por operación para el historial. Las claves y títulos vienen de un tercero. */
export function describeOp(op: ChangeOp): string {
  switch (op.type) {
    case 'create_issue':
      return `Crear ${op.draft.type} «${op.draft.summary}»`;
    case 'update_fields':
      return `Editar ${op.key} (${Object.keys(op.after)
        .map((field) => FIELD_NAMES[field] ?? field)
        .join(', ')})`;
    case 'add_link':
      return `Agregar un vínculo en ${op.key} con ${op.link.key}`;
    case 'remove_link':
      return `Quitar el vínculo de ${op.key} con ${op.link.key}`;
    case 'move_to_sprint':
      return `Mover ${op.keys.join(', ')} al sprint ${op.sprintId}`;
    case 'move_to_backlog':
      return `Mover ${op.keys.join(', ')} al backlog`;
    case 'transition':
      return `Pasar ${op.key} de «${op.before}» a «${op.after}»`;
  }
}

/** Los enlaces de datos de terceros solo se siguen si son `http` o `https`. */
export const isWebUrl = (url: string): boolean => /^https?:\/\//i.test(url);
