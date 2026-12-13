import { z } from 'zod';
import { RepoName, RepoOwner } from './repoConfig.js';
import { TaskIssue, TaskSprint, TaskStatus } from './tasks.js';

/**
 * Mapa del sprint (ATAL-75): lo que entrega `sprint-map` a la web. Títulos, nombres y
 * descripciones vienen de Jira: dato no confiable.
 */

const key = z.string().min(1);
const keys = z.array(key);
const count = z.number().int().nonnegative();
const readAt = z.iso.datetime({ offset: true });

/** Dependientes a partir de los cuales (si son más) hay un cuello de botella. */
export const DEFAULT_BOTTLENECK_THRESHOLD = 2;

/** Minutos desde la lectura a partir de los cuales la web vuelve a leer el mapa de Jira. */
export const DEFAULT_STALE_AFTER_MINUTES = 5;

/** Configuración de la herramienta por repositorio. */
export const SprintMapSettings = z.strictObject({
  bottleneckThreshold: z.number().int().min(1).max(100).default(DEFAULT_BOTTLENECK_THRESHOLD),
  staleAfterMinutes: z.number().int().min(1).max(1440).default(DEFAULT_STALE_AFTER_MINUTES),
});
export type SprintMapSettings = z.infer<typeof SprintMapSettings>;

/** Con qué color se pinta una historia; el texto del estado es el de Jira. */
export const SprintMapPhase = z.enum(['todo', 'in_progress', 'in_review', 'done']);
export type SprintMapPhase = z.infer<typeof SprintMapPhase>;

/** En qué se mide el camino crítico y el avance. */
export const SprintMapUnit = z.enum(['points', 'issues']);
export type SprintMapUnit = z.infer<typeof SprintMapUnit>;

export const SprintMapAssignee = z.object({
  id: z.string(),
  name: z.string(),
  initials: z.string(),
});
export type SprintMapAssignee = z.infer<typeof SprintMapAssignee>;

/** Otro issue nombrado por el mapa; sin permiso o de otro proyecto, solo se conoce su clave. */
export const SprintMapRef = z.object({
  key,
  title: z.string().nullable(),
  url: z.url({ protocol: /^https?$/ }).nullable(),
  status: TaskStatus.nullable(),
});
export type SprintMapRef = z.infer<typeof SprintMapRef>;

export const SprintMapNode = SprintMapRef.extend({
  /** Está fuera del sprint y aparece porque bloquea o espera a una historia de él. */
  external: z.boolean(),
  phase: SprintMapPhase.nullable(),
  points: z.number().nonnegative().nullable(),
  assignee: SprintMapAssignee.nullable(),
  epic: SprintMapRef.nullable(),
  /** Sin terminar y con algún bloqueo directo sin terminar. */
  blocked: z.boolean(),
  /** Desde 0, la capa sin bloqueos. */
  layer: count,
  /** Posición dentro de la capa. */
  order: count,
  /** Índice en `cycles` si forma parte de un ciclo de bloqueo. */
  cycle: count.nullable(),
  /** Lo que la bloquea y lo que espera por ella, de forma transitiva. */
  chain: z.object({ blockedBy: keys, blocking: keys }),
});
export type SprintMapNode = z.infer<typeof SprintMapNode>;

/** En `blocks`, `from` bloquea a `to`. */
export const SprintMapEdge = z.object({
  from: key,
  to: key,
  type: z.enum(['blocks', 'relates']),
  critical: z.boolean(),
});
export type SprintMapEdge = z.infer<typeof SprintMapEdge>;

export const SprintMapCriticalPath = z.object({
  keys,
  total: z.number().nonnegative(),
  unit: SprintMapUnit,
});
export type SprintMapCriticalPath = z.infer<typeof SprintMapCriticalPath>;

export const SprintMapBottleneck = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('issue'), key, dependents: keys }),
  z.object({ kind: z.literal('assignee'), assignee: SprintMapAssignee, dependents: keys }),
]);
export type SprintMapBottleneck = z.infer<typeof SprintMapBottleneck>;

const blockedList = z.array(z.object({ key, blockedBy: keys }));

export const SprintMapRisks = z.object({
  bottlenecks: z.array(SprintMapBottleneck),
  blockedByNotStarted: blockedList,
  /** Ciclos con alguna historia sin terminar. */
  cycles: z.array(keys),
});
export type SprintMapRisks = z.infer<typeof SprintMapRisks>;

export const SprintMapRecommendation = z.object({
  startKey: key.nullable(),
  unblockKey: key.nullable(),
  /** Historias del camino crítico que esperan por `unblockKey`. */
  unblockCount: count,
  text: z.string(),
});
export type SprintMapRecommendation = z.infer<typeof SprintMapRecommendation>;

export const SprintMapActions = z.object({
  blocked: blockedList,
  ready: keys,
  unestimated: keys,
  unassigned: keys,
  recommendation: SprintMapRecommendation,
});
export type SprintMapActions = z.infer<typeof SprintMapActions>;

const progress = z.object({ done: z.number().nonnegative(), total: z.number().nonnegative() });

export const SprintMapHeader = z.object({
  sprint: TaskSprint,
  /** De lunes a viernes, contando hoy; `null` si el sprint no tiene fecha de fin. */
  businessDaysLeft: count.nullable(),
  issues: progress,
  /** `null` si no hay puntos: el avance se mide por cantidad. */
  points: progress.nullable(),
  unit: SprintMapUnit,
});
export type SprintMapHeader = z.infer<typeof SprintMapHeader>;

/** Respuesta de `GET /api/tools/sprint_map/maps?repo=&sprint=`. */
export const SprintMap = z.object({
  header: SprintMapHeader,
  nodes: z.array(SprintMapNode),
  edges: z.array(SprintMapEdge),
  /** Claves por capa, ya ordenadas. */
  layers: z.array(keys),
  cycles: z.array(keys),
  criticalPath: SprintMapCriticalPath.nullable(),
  risks: SprintMapRisks,
  actions: SprintMapActions,
  warnings: z.array(z.string()),
  readAt,
  /** Jira no respondió y se entregó lo guardado. */
  stale: z.boolean(),
});
export type SprintMap = z.infer<typeof SprintMap>;

/** Respuesta de `GET /api/tools/sprint_map/sprints?repo=`. */
export const SprintMapSprintsResponse = z.object({
  sprints: z.array(TaskSprint),
  readAt,
  stale: z.boolean(),
});
export type SprintMapSprintsResponse = z.infer<typeof SprintMapSprintsResponse>;

/** Respuesta de `GET /api/tools/sprint_map/issues/:key?repo=`. */
export const SprintMapIssueDetail = z.object({
  issue: TaskIssue,
  epic: SprintMapRef.nullable(),
  sprint: z.object({ id: z.string(), name: z.string() }).nullable(),
  blockedBy: z.array(SprintMapRef),
  blocking: z.array(SprintMapRef),
  readAt,
  stale: z.boolean(),
});
export type SprintMapIssueDetail = z.infer<typeof SprintMapIssueDetail>;

/** Filas por página del listado de issues. */
export const SPRINT_MAP_PAGE_SIZE = 25;

/** Valor del filtro de sprint para los issues que no están en ninguno. */
export const NO_SPRINT = 'none';

export const SprintMapListItem = z.object({
  key,
  title: z.string(),
  status: TaskStatus,
  phase: SprintMapPhase,
  points: z.number().nonnegative().nullable(),
  assignee: SprintMapAssignee.nullable(),
  /** Sin terminar y con algún bloqueo directo sin terminar. */
  blocked: z.boolean(),
});
export type SprintMapListItem = z.infer<typeof SprintMapListItem>;

/** Los valores por los que se puede filtrar: salen de todo el proyecto, no de la página. */
export const SprintMapListOptions = z.object({
  statuses: z.array(z.string()),
  assignees: z.array(SprintMapAssignee),
  epics: z.array(z.object({ key, title: z.string().nullable() })),
  sprints: z.array(TaskSprint),
});
export type SprintMapListOptions = z.infer<typeof SprintMapListOptions>;

/** Respuesta de `GET /api/tools/sprint_map/issues?repo=`. */
export const SprintMapIssueList = z.object({
  issues: z.array(SprintMapListItem),
  /** Cuántos cumplen los filtros, en todas las páginas. */
  total: count,
  /** Desde 1; si se pide una que ya no existe, es la última. */
  page: z.number().int().positive(),
  pageSize: z.number().int().positive(),
  options: SprintMapListOptions,
  /** Las bloqueadas de todo el proyecto: el detalle puede abrir una que no está en la página. */
  blockedKeys: keys,
  warnings: z.array(z.string()),
  readAt,
  stale: z.boolean(),
});
export type SprintMapIssueList = z.infer<typeof SprintMapIssueList>;

/**
 * Resumen del contenido del sprint (ATAL-80): lo escribe Claude desde la sesión del usuario vía
 * MCP y el servicio solo lo valida y lo guarda. Trata del contenido del sprint, no de su avance.
 * Todo su texto llega de Claude: dato no confiable.
 */

/** Un riesgo o una sugerencia del resumen, con las historias a las que se refiere. */
export const SprintSummaryItem = z.strictObject({
  title: z.string().trim().min(1).max(200),
  detail: z.string().trim().min(1).max(4000),
  issueKeys: z.array(key.max(50)).max(50),
});
export type SprintSummaryItem = z.infer<typeof SprintSummaryItem>;

/** Id de un sprint de Jira (no `active`: el resumen es de un sprint concreto). */
export const SprintId = z.string().regex(/^[1-9]\d{0,17}$/, 'debe ser el id de un sprint');

/** Entrada de la herramienta MCP `submit_sprint_summary`. */
export const SubmitSprintSummaryInput = z.strictObject({
  repo: z
    .string()
    .refine(
      (value) => {
        const [owner, name, ...rest] = value.split('/');
        return (
          rest.length === 0 &&
          RepoOwner.safeParse(owner).success &&
          RepoName.safeParse(name).success
        );
      },
      { message: 'debe tener la forma owner/nombre' },
    )
    .describe('Repositorio como owner/nombre.'),
  sprintId: SprintId.describe('El id del sprint que informó get_sprint_state.'),
  reportedModel: z.string().trim().max(100).optional().describe('Modelo que escribió el resumen.'),
  summary: z
    .string()
    .trim()
    .min(1)
    .max(20_000)
    .describe('Qué contiene el sprint, en Markdown y en español. Sin avance ni estados.'),
  risks: z
    .array(SprintSummaryItem)
    .max(20)
    .describe('Riesgos de alcance o por dependencias, con las claves de las historias.'),
  suggestions: z
    .array(SprintSummaryItem)
    .max(20)
    .describe('Sugerencias sobre el contenido del sprint, con las claves de las historias.'),
});
export type SubmitSprintSummaryInput = z.infer<typeof SubmitSprintSummaryInput>;

/** Una historia del conjunto guardado con el resumen. */
export const SprintSummaryIssue = z.object({ key, title: z.string().nullable() });
export type SprintSummaryIssue = z.infer<typeof SprintSummaryIssue>;

/** Un resumen guardado. */
export const SprintSummary = z.object({
  id: z.number().int().positive(),
  repo: z.string(),
  sprintId: z.string(),
  sprintName: z.string(),
  createdAt: readAt,
  reportedModel: z.string().nullable(),
  summary: z.string(),
  risks: z.array(SprintSummaryItem),
  suggestions: z.array(SprintSummaryItem),
  /** Las historias del sprint cuando se guardó el resumen. */
  issues: z.array(SprintSummaryIssue),
});
export type SprintSummary = z.infer<typeof SprintSummary>;

/** Respuesta de `GET /api/tools/sprint_map/summaries/latest?repo=&sprint=`. */
export const SprintSummaryLatest = z.object({
  /** `null` si el sprint todavía no tiene resumen. */
  summary: SprintSummary.nullable(),
  /** Entraron o salieron historias desde el resumen; los cambios de estado no cuentan. */
  changed: z.boolean(),
  added: z.array(SprintSummaryIssue),
  removed: z.array(SprintSummaryIssue),
});
export type SprintSummaryLatest = z.infer<typeof SprintSummaryLatest>;
