import { z } from 'zod';
import { TaskIssueChanges, TaskIssueDraft, TaskLink } from './tasks.js';

/**
 * Cambios que una herramienta propone sobre el backlog (ATAL-49). Una herramienta registra un
 * `ChangeSet`; solo la web lo aplica, tras ver la vista previa. Los textos (títulos, claves,
 * descripciones) vienen de un tercero: dato no confiable, siempre validado con zod.
 */

const id = z.string().min(1);
const date = z.iso.datetime({ offset: true });

/** Tope de operaciones por `ChangeSet`: una vista previa y un aplicado manejables. */
export const MAX_CHANGE_OPS = 50;

/** Largo máximo del resumen que redacta quien propone el cambio. */
export const MAX_SUMMARY_CHARS = 1000;

/** El issue se creó, pero no se pudo mover a su sprint: el cambio queda aplicado en parte. */
export const CREATED_NOT_MOVED = 'CREATED_NOT_MOVED';

/** Sprint en el que está un issue (`null`: en el backlog). Lo usa `before` para poder deshacer. */
const SprintPlacement = z.strictObject({ key: id, sprintId: id.nullable() });

export const ChangeOp = z.discriminatedUnion('type', [
  z.strictObject({
    type: z.literal('create_issue'),
    draft: TaskIssueDraft,
    /** Sprint al que se mueve el issue recién creado; sin él, queda en el backlog (ATAL-78). */
    sprintId: id.optional(),
  }),
  z.strictObject({
    type: z.literal('update_fields'),
    key: id,
    /** Valores actuales de los campos que se tocan; `after` tiene exactamente esos campos. */
    before: TaskIssueChanges,
    after: TaskIssueChanges,
  }),
  z.strictObject({ type: z.literal('add_link'), key: id, link: TaskLink }),
  z.strictObject({ type: z.literal('remove_link'), key: id, link: TaskLink }),
  z.strictObject({
    type: z.literal('move_to_sprint'),
    sprintId: id,
    keys: z.array(id).min(1),
    before: z.array(SprintPlacement),
  }),
  z.strictObject({
    type: z.literal('move_to_backlog'),
    keys: z.array(id).min(1),
    before: z.array(SprintPlacement),
  }),
  z.strictObject({
    type: z.literal('transition'),
    key: id,
    /** Nombres de estado. */
    before: z.string().min(1),
    after: z.string().min(1),
  }),
]);
export type ChangeOp = z.infer<typeof ChangeOp>;
export type ChangeOpType = ChangeOp['type'];

/** Que el `before` y el `after` de una edición toquen los mismos campos, y al menos uno. */
function sameFields(op: ChangeOp): boolean {
  if (op.type === 'move_to_sprint' || op.type === 'move_to_backlog') {
    const keys = new Set(op.keys);
    return (
      keys.size === op.keys.length &&
      op.before.length === keys.size &&
      op.before.every((placement) => keys.has(placement.key))
    );
  }
  if (op.type !== 'update_fields') return true;
  const before = Object.keys(op.before).sort();
  const after = Object.keys(op.after).sort();
  return before.length > 0 && before.join() === after.join();
}

const ValidOp = ChangeOp.refine(sameFields, {
  message:
    'El «before» debe cubrir los mismos campos o claves que el cambio, sin repetidos y sin quedar vacío.',
});

/** Lo que registra una herramienta. El gateway valida que `repoId` exista y tenga Jira. */
export const ChangeSetInput = z.strictObject({
  repoId: z.number().int().positive(),
  /** Id de la herramienta que propone (`pr_reviewer`, `linter`…). */
  originTool: z
    .string()
    .min(1)
    .max(60)
    .regex(/^[a-z][a-z0-9_-]*$/),
  title: z.string().min(1).max(200),
  /** Párrafo corto, redactado por quien propone (la IA o la herramienta), que explica el cambio. */
  summary: z.string().trim().min(1).max(MAX_SUMMARY_CHARS).optional(),
  ops: z.array(ValidOp).min(1).max(MAX_CHANGE_OPS),
});
export type ChangeSetInput = z.infer<typeof ChangeSetInput>;

export const ChangeStatus = z.enum([
  'pending',
  /** Se está aplicando: si el gateway se corta en este estado, al arrancar se resuelve. */
  'applying',
  'applied',
  'partially_applied',
  'failed',
  'undone',
  'discarded',
]);
export type ChangeStatus = z.infer<typeof ChangeStatus>;

export const OpResultStatus = z.enum([
  'pending',
  'applied',
  /** Falló al aplicar: Jira lo rechazó de forma clara. */
  'failed',
  /** No se intentó porque una anterior falló. */
  'skipped',
  /** No se pudo confirmar si se aplicó (red, 5xx o corte del gateway): hay que mirar Jira. */
  'unconfirmed',
  'undone',
  /** Falló al deshacer. */
  'undo_failed',
  /** No se puede deshacer (`create_issue`). */
  'not_undoable',
]);
export type OpResultStatus = z.infer<typeof OpResultStatus>;

export const OpResult = z.strictObject({
  status: OpResultStatus,
  /** Código de error estable cuando falló. */
  code: z.string().optional(),
  /** Mensaje corto: nunca lleva credenciales ni la URL de la API. */
  message: z.string().optional(),
  /** Solo `create_issue` aplicado: el issue creado. */
  createdKey: z.string().optional(),
  createdUrl: z.url({ protocol: /^https?$/ }).optional(),
});
export type OpResult = z.infer<typeof OpResult>;

/** Un `ChangeSet` guardado por el gateway. */
export const BacklogChange = z.strictObject({
  id: z.number().int().positive(),
  repoId: z.number().int().positive(),
  originTool: z.string(),
  title: z.string(),
  /** El párrafo que redactó quien propuso el cambio; `null` si no mandó ninguno. */
  summary: z.string().nullable(),
  status: ChangeStatus,
  ops: z.array(ChangeOp),
  /** Una por operación, en el mismo orden. */
  results: z.array(OpResult),
  createdAt: date,
  appliedAt: date.nullable(),
  undoneAt: date.nullable(),
});
export type BacklogChange = z.infer<typeof BacklogChange>;

/** `POST /internal/backlog-changes`: dónde revisarlo. */
export const BacklogChangeCreated = z.strictObject({
  id: z.number().int().positive(),
  reviewUrl: z.string(),
});
export type BacklogChangeCreated = z.infer<typeof BacklogChangeCreated>;

/** Una fila de la tabla de la vista previa: un campo con su antes y su después. */
export const PreviewRow = z.strictObject({
  label: z.string(),
  /** `null`: no hay valor (issue nuevo, vínculo inexistente, campo vacío). */
  before: z.string().nullable(),
  after: z.string().nullable(),
});
export type PreviewRow = z.infer<typeof PreviewRow>;

export const PreviewOp = z.strictObject({
  index: z.number().int().nonnegative(),
  type: z.enum([
    'create_issue',
    'update_fields',
    'add_link',
    'remove_link',
    'move_to_sprint',
    'move_to_backlog',
    'transition',
  ]),
  /** Lo arma el gateway, no la herramienta, para que no lo falsee. */
  title: z.string(),
  /** Claves de los issues que toca. */
  keys: z.array(z.string()),
  rows: z.array(PreviewRow),
  /** Campos cuyo valor en Jira ya no coincide con el `before` propuesto. */
  conflictFields: z.array(z.string()),
});
export type PreviewOp = z.infer<typeof PreviewOp>;

/** `GET /api/backlog-changes/:id/preview`. */
export const ChangePreview = z.strictObject({
  id: z.number().int().positive(),
  repoId: z.number().int().positive(),
  originTool: z.string(),
  title: z.string(),
  /** El párrafo que redactó quien propuso el cambio; `null` si no mandó ninguno. */
  summary: z.string().nullable(),
  status: ChangeStatus,
  ops: z.array(PreviewOp),
  /** Hay algún conflicto: aplicar daría 409 `CONFLICT`. */
  hasConflicts: z.boolean(),
  /** El repositorio tiene `jira.writeEnabled`. */
  writeEnabled: z.boolean(),
  /** Hash del contenido mostrado; `apply` lo exige igual. */
  previewHash: z.string().regex(/^[0-9a-f]{64}$/),
});
export type ChangePreview = z.infer<typeof ChangePreview>;

/** Body de `POST /api/backlog-changes/:id/apply`. */
export const ApplyChangeBody = z.strictObject({
  previewHash: z.string().regex(/^[0-9a-f]{64}$/),
});
export type ApplyChangeBody = z.infer<typeof ApplyChangeBody>;

/** `GET /api/backlog-changes?repo=`. */
export const BacklogChangeListResponse = z.strictObject({
  changes: z.array(BacklogChange),
});
export type BacklogChangeListResponse = z.infer<typeof BacklogChangeListResponse>;

/** Detalle de un 409 `CONFLICT`: qué campos cambiaron en Jira desde que se propuso. */
export const ChangeConflict = z.strictObject({
  opIndex: z.number().int().nonnegative(),
  key: z.string(),
  fields: z.array(z.string()),
});
export type ChangeConflict = z.infer<typeof ChangeConflict>;
