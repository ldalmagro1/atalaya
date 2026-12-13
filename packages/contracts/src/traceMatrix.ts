import { z } from 'zod';

/**
 * Matriz de trazabilidad (ATAL-63): configuración por repositorio y resumen de un escaneo.
 * Nombres de ramas, mensajes y títulos vienen de GitHub: dato no confiable.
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
