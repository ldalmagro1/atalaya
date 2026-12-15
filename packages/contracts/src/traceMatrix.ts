import { z } from 'zod';
import { TaskIssueType, TaskStatus } from './tasks.js';

/**
 * Matriz de trazabilidad: configuración por repositorio y resumen de un escaneo (ATAL-63) y el
 * cruce de requerimientos, código y pruebas (ATAL-64). Nombres de ramas, mensajes y títulos vienen
 * de GitHub y los issues de Jira: dato no confiable.
 */

/** Archivos que se leen como pruebas, si el repositorio no dice otra cosa. */
export const DEFAULT_TRACE_TEST_GLOBS = [
  '**/*.{test,spec}.{ts,tsx,js}',
  '**/test_*.py',
  '**/*_test.py',
  '**/tests/**',
];

const glob = z.string().trim().min(1).max(200);

/** Configuración de la herramienta por repositorio (`tools.trace_matrix.settings`). */
export const TraceMatrixSettings = z.strictObject({
  testGlobs: z.array(glob).min(1).max(50).default(DEFAULT_TRACE_TEST_GLOBS),
  /** Rama cuyos commits se recorren; `null` usa la rama principal del repositorio. */
  baseBranch: z.string().trim().min(1).max(255).nullable().default(null),
  /** Ramas que no se recorren; admite globs (`dependabot/**`). */
  ignoreBranches: z.array(glob).max(100).default([]),
});
export type TraceMatrixSettings = z.infer<typeof TraceMatrixSettings>;

/** Dónde se encontró una referencia. */
export const TraceSourceType = z.enum(['branch', 'commit', 'pull_request', 'test']);
export type TraceSourceType = z.infer<typeof TraceSourceType>;

/** Avisos de un escaneo incompleto: GitHub no entregó todo. */
export const TraceScanWarning = z.enum([
  'BRANCHES_TRUNCATED',
  'COMMITS_TRUNCATED',
  'PULL_REQUESTS_TRUNCATED',
  'TREE_TRUNCATED',
  /** Algún archivo de prueba no se leyó: más de 1 MB o binario (una imagen, un zip…). */
  'TEST_FILES_SKIPPED',
  /** Hay más archivos de prueba que el máximo que se lee en un escaneo: los demás no se leyeron. */
  'TEST_FILES_TRUNCATED',
]);
export type TraceScanWarning = z.infer<typeof TraceScanWarning>;

export const TraceScanRequest = z.strictObject({
  /** `owner/nombre` de un repositorio dado de alta. */
  repo: z.string().min(3).max(140),
});
export type TraceScanRequest = z.infer<typeof TraceScanRequest>;

const count = z.number().int().nonnegative();

/** Resultado de un escaneo terminado: las referencias quedan guardadas para el cruce (ATAL-64). */
export const TraceScanSummary = z.object({
  scanId: z.number().int().positive(),
  repo: z.string(),
  baseBranch: z.string(),
  headSha: z.string(),
  scannedAt: z.iso.datetime({ offset: true }),
  /** Referencias que cumplen el patrón de ID, por origen. */
  refs: z.record(TraceSourceType, count),
  /** Issues distintos referenciados. */
  issues: count,
  /** Keys que no cumplen el patrón pero se parecen a la clave del proyecto. */
  similarRefs: count,
  /** Archivos de prueba leídos. */
  testFiles: count,
  warnings: z.array(TraceScanWarning),
});
export type TraceScanSummary = z.infer<typeof TraceScanSummary>;

const ScanId = z.number().int().positive();
const timestamp = z.iso.datetime({ offset: true });

/** En curso, terminado o fallido. */
export const TraceScanStatus = z.enum(['running', 'done', 'failed']);
export type TraceScanStatus = z.infer<typeof TraceScanStatus>;

/**
 * Un escaneo, como lo devuelven `POST /scans` (202) y `GET /scans/:id`. Corre en segundo plano:
 * se consulta hasta que deja de estar `running`.
 */
export const TraceScan = z.discriminatedUnion('status', [
  z.object({
    status: z.literal('running'),
    scanId: ScanId,
    repo: z.string(),
    startedAt: timestamp,
  }),
  z.object({
    status: z.literal('done'),
    scanId: ScanId,
    repo: z.string(),
    startedAt: timestamp,
    summary: TraceScanSummary,
  }),
  z.object({
    status: z.literal('failed'),
    scanId: ScanId,
    repo: z.string(),
    startedAt: timestamp,
    finishedAt: timestamp,
    /** `BASE_BRANCH_NOT_FOUND`, un error de GitHub, `SCAN_INTERRUPTED`… */
    error: z.object({ code: z.string(), message: z.string() }),
  }),
]);
export type TraceScan = z.infer<typeof TraceScan>;

/** Qué requerimientos cruzar si el pedido no dice otra cosa. */
export const DEFAULT_TRACE_ISSUE_TYPES = ['story', 'task', 'bug'] as const;

/** Los requerimientos del alcance: por tipo de issue y, si se pide, solo los de un sprint. */
export const TraceScope = z.strictObject({
  types: z.array(TaskIssueType).min(1).max(TaskIssueType.options.length).optional(),
  sprintId: z
    .string()
    .regex(/^[1-9]\d{0,17}$/)
    .optional(),
});
export type TraceScope = z.infer<typeof TraceScope>;

export const TraceMatrixRequest = z.strictObject({
  /** `owner/nombre` de un repositorio dado de alta. */
  repo: z.string().min(3).max(140),
  scope: TraceScope.optional(),
  /** Vuelve a escanear el repositorio y a leer Jira, aunque lo guardado sea reciente. */
  refresh: z.boolean().optional(),
});
export type TraceMatrixRequest = z.infer<typeof TraceMatrixRequest>;

/** Estado de una fila. Los cuatro primeros son de un requerimiento. */
export const TraceRowStatus = z.enum([
  'covered',
  'untested',
  'in_progress',
  'not_implemented',
  'orphan_code',
]);
export type TraceRowStatus = z.infer<typeof TraceRowStatus>;

const httpUrl = z.url({ protocol: /^https?$/ });

/** Una referencia en GitHub: rama, commit, PR o prueba. */
export const TraceRef = z.object({
  type: TraceSourceType,
  /** Nombre de rama, sha de commit, número de PR o ruta de la prueba. */
  id: z.string(),
  url: httpUrl,
  /** Lo que se muestra: título del PR, primera línea del commit, rama o ruta. */
  label: z.string(),
  /** Dónde está el ID dentro del origen; vacío si la fila es código sin requerimiento. */
  locations: z.array(z.string()),
  /** Solo en los PR. */
  pullState: z.enum(['open', 'merged']).optional(),
});
export type TraceRef = z.infer<typeof TraceRef>;

export const TraceRowIssue = z.object({
  key: z.string(),
  url: httpUrl,
  summary: z.string(),
  type: TaskIssueType,
  status: TaskStatus,
  sprintIds: z.array(z.string()),
  /** La épica a la que pertenece; `null` si no tiene (o en una matriz guardada antes de ATAL-65). */
  epic: z.object({ key: z.string(), summary: z.string() }).nullable().default(null),
  /** Puntos de historia; `null` si no tiene. */
  points: z.number().nonnegative().nullable().default(null),
  /** Nombre del responsable; `null` sin asignar. */
  assignee: z.string().nullable().default(null),
});
export type TraceRowIssue = z.infer<typeof TraceRowIssue>;

export const TraceRow = z.object({
  /** Key del issue, `pr:<número>` o `commits` (los commits sueltos sin issue). */
  id: z.string(),
  status: TraceRowStatus,
  /** `null` en `orphan_code`. */
  issue: TraceRowIssue.nullable(),
  refs: z.array(TraceRef),
});
export type TraceRow = z.infer<typeof TraceRow>;

export const TraceFindingType = z.enum([
  /** Terminado en Jira y sin implementación. */
  'done_not_implemented',
  'implemented_untested',
  /** Un PR o los commits sueltos no referencian ningún issue. */
  'code_without_issue',
  /** Una prueba referencia un issue que no existe en Jira. */
  'test_unknown_issue',
  /** Una key que se parece a la del proyecto: posible error de tipeo. */
  'similar_key',
]);
export type TraceFindingType = z.infer<typeof TraceFindingType>;

export const TraceFinding = z.object({
  type: TraceFindingType,
  /** La fila a la que lleva; `null` si no hay. */
  rowId: z.string().nullable(),
  /** En `similar_key`, la key que probablemente se quiso escribir. */
  issueKey: z.string().nullable(),
  /** Solo en `similar_key`: como figura en el texto. */
  foundKey: z.string().nullable(),
  ref: TraceRef.nullable(),
});
export type TraceFinding = z.infer<typeof TraceFinding>;

/** Solo sobre los requerimientos del alcance: el código sin requerimiento no cuenta. */
export const TraceCoverage = z.object({
  /** `covered` sobre el total, con un decimal; `null` si el alcance no tiene requerimientos. */
  percent: z.number().min(0).max(100).nullable(),
  total: count,
  byStatus: z.object({
    covered: count,
    untested: count,
    in_progress: count,
    not_implemented: count,
  }),
});
export type TraceCoverage = z.infer<typeof TraceCoverage>;

const matrixBase = {
  matrixId: z.number().int().positive(),
  repo: z.string(),
  startedAt: timestamp,
  scope: z.object({ types: z.array(TaskIssueType), sprintId: z.string().nullable() }),
};

/**
 * Una matriz, como la devuelven `POST /matrices` (202) y `GET /matrices/:id`. Se arma en segundo
 * plano (puede tener que escanear): se consulta hasta que deja de estar `running`.
 */
export const TraceMatrix = z.discriminatedUnion('status', [
  z.object({ status: z.literal('running'), ...matrixBase }),
  z.object({
    status: z.literal('done'),
    ...matrixBase,
    finishedAt: timestamp,
    scanId: ScanId,
    scannedAt: timestamp,
    issuesReadAt: timestamp,
    /** Cobertura de la matriz anterior del mismo repositorio y alcance; `null` si no hay. */
    previousPercent: z.number().min(0).max(100).nullable().default(null),
    /** Jira no respondió y se usó lo guardado. */
    stale: z.boolean(),
    coverage: TraceCoverage,
    rows: z.array(TraceRow),
    findings: z.array(TraceFinding),
    /** Avisos del escaneo y de la lectura de Jira: la matriz puede estar incompleta. */
    warnings: z.array(z.string()),
  }),
  z.object({
    status: z.literal('failed'),
    ...matrixBase,
    finishedAt: timestamp,
    /** Un error del escaneo, de Jira o `MATRIX_INTERRUPTED`… */
    error: z.object({ code: z.string(), message: z.string() }),
  }),
]);
export type TraceMatrix = z.infer<typeof TraceMatrix>;
