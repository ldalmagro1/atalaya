import { z } from 'zod';

/**
 * Modelo neutral de tareas: lo que las herramientas saben de un backlog, sin depender de Jira.
 * Los ids son texto y las fechas, ISO 8601: cada adaptador traduce los suyos. Títulos,
 * descripciones y nombres vienen de un tercero: dato no confiable.
 */

const id = z.string().min(1);
const date = z.iso.datetime({ offset: true });

export const TaskIssueType = z.enum(['story', 'task', 'bug', 'epic', 'subtask', 'other']);
export type TaskIssueType = z.infer<typeof TaskIssueType>;

export const TaskStatusCategory = z.enum(['todo', 'in_progress', 'done']);
export type TaskStatusCategory = z.infer<typeof TaskStatusCategory>;

export const TaskStatus = z.object({ name: z.string().min(1), category: TaskStatusCategory });
export type TaskStatus = z.infer<typeof TaskStatus>;

export const TaskLinkType = z.enum([
  'blocks',
  'is_blocked_by',
  'relates',
  'duplicates',
  'is_duplicated_by',
]);
export type TaskLinkType = z.infer<typeof TaskLinkType>;

/** Vínculo de un issue con otro, visto desde el primero. */
export const TaskLink = z.object({
  type: TaskLinkType,
  key: id,
  /** Estado del otro issue, si el proveedor lo entrega junto al vínculo. Escribir lo ignora. */
  status: TaskStatus.optional(),
});
export type TaskLink = z.infer<typeof TaskLink>;

export const TaskAssignee = z.object({ id, name: z.string() });
export type TaskAssignee = z.infer<typeof TaskAssignee>;

export const TaskIssue = z.object({
  key: id,
  id,
  url: z.url({ protocol: /^https?$/ }),
  summary: z.string(),
  /** Markdown. */
  description: z.string().nullable(),
  /** La descripción tiene un formato que se perdería al reescribirla (ATAL-78). */
  descriptionLocked: z.boolean().optional(),
  type: TaskIssueType,
  status: TaskStatus,
  points: z.number().nonnegative().nullable(),
  assignee: TaskAssignee.nullable(),
  epicKey: id.nullable(),
  parentKey: id.nullable(),
  labels: z.array(z.string()),
  sprintIds: z.array(id),
  links: z.array(TaskLink),
  createdAt: date,
  updatedAt: date,
  resolvedAt: date.nullable(),
});
export type TaskIssue = z.infer<typeof TaskIssue>;

export const TaskSprintState = z.enum(['future', 'active', 'closed']);
export type TaskSprintState = z.infer<typeof TaskSprintState>;

export const TaskSprint = z.object({
  id,
  boardId: id,
  name: z.string(),
  state: TaskSprintState,
  goal: z.string().nullable(),
  /** Un sprint futuro puede no tener fechas. */
  startDate: date.nullable(),
  endDate: date.nullable(),
  completeDate: date.nullable(),
});
export type TaskSprint = z.infer<typeof TaskSprint>;

export const TaskBoardType = z.enum(['scrum', 'kanban']);
export type TaskBoardType = z.infer<typeof TaskBoardType>;

export const TaskBoard = z.object({ id, name: z.string(), type: TaskBoardType });
export type TaskBoard = z.infer<typeof TaskBoard>;

/** Puntos y cantidad de issues; sin puntos que sumar, `points` es `null`. */
export const SprintTotals = z.object({
  points: z.number().nonnegative().nullable(),
  issues: z.number().int().nonnegative(),
});
export type SprintTotals = z.infer<typeof SprintTotals>;

/** Qué se comprometió, cambió y completó en un sprint cerrado (lo calcula ATAL-47). */
export const SprintHistory = z.object({
  sprintId: id,
  name: z.string(),
  startDate: date.nullable(),
  endDate: date.nullable(),
  completeDate: date.nullable(),
  committed: SprintTotals,
  added: SprintTotals,
  removed: SprintTotals,
  completed: SprintTotals,
  carriedOver: z.array(id),
  historyComplete: z.boolean(),
});
export type SprintHistory = z.infer<typeof SprintHistory>;

/** Qué issues buscar. Las herramientas nunca escriben el lenguaje de consulta del proveedor. */
export const TaskQuery = z
  .strictObject({
    scope: z.enum(['backlog', 'sprint', 'project', 'keys']),
    sprintId: id.optional(),
    keys: z.array(id).min(1).optional(),
    text: z.string().min(1).optional(),
  })
  .refine((query) => query.scope !== 'sprint' || query.sprintId !== undefined, {
    path: ['sprintId'],
    message: 'Es obligatorio con scope «sprint».',
  })
  .refine((query) => query.scope !== 'keys' || query.keys !== undefined, {
    path: ['keys'],
    message: 'Es obligatorio con scope «keys».',
  });
export type TaskQuery = z.infer<typeof TaskQuery>;

/** Opciones de una búsqueda. */
export const TaskSearchOptions = z.strictObject({
  /** Tope de issues a devolver; sin él se lee hasta el tope de páginas del proveedor. */
  maxResults: z.number().int().positive().optional(),
});
export type TaskSearchOptions = z.infer<typeof TaskSearchOptions>;

export const TaskSearchResult = z.object({
  issues: z.array(TaskIssue),
  total: z.number().int().nonnegative().optional(),
  /** Códigos estables de lo que quedó incompleto, como `STORY_POINTS_FIELD_NOT_CONFIGURED`. */
  warnings: z.array(z.string()).optional(),
});
export type TaskSearchResult = z.infer<typeof TaskSearchResult>;

/** Campos de un issue que se pueden escribir (ATAL-49). */
const editableFields = {
  summary: z.string().min(1),
  description: z.string().nullable(),
  points: z.number().nonnegative().nullable(),
  assigneeId: id.nullable(),
  labels: z.array(z.string().min(1)),
};

export const TaskIssueChanges = z.strictObject(editableFields).partial();
export type TaskIssueChanges = z.infer<typeof TaskIssueChanges>;

export const TaskIssueDraft = z
  .strictObject(editableFields)
  .partial()
  .extend({ type: TaskIssueType, summary: editableFields.summary, parentKey: id.optional() });
export type TaskIssueDraft = z.infer<typeof TaskIssueDraft>;

/** Opciones de toda lectura con caché. */
export const TaskReadOptions = z.strictObject({
  /** Ignora la caché, consulta al proveedor y actualiza `cachedAt`. */
  refresh: z.boolean().optional(),
});
export type TaskReadOptions = z.infer<typeof TaskReadOptions>;

/**
 * Lo que devuelve una lectura con caché. `cachedAt` es cuándo se pidió el dato al proveedor;
 * `stale` es `true` si el proveedor no respondió y se entregó lo guardado, aunque haya vencido.
 */
export interface Cached<T> {
  data: T;
  cachedAt: string;
  stale: boolean;
}
