import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { z } from 'zod';

/** Raíz del repositorio: `trace-matrix/src` → `..` → `..`. */
export const REPO_ROOT = resolve(import.meta.dirname, '..', '..');

const port = z.coerce.number().int().min(1).max(65535);

const schema = z.object({
  /** Con valor por defecto: una instalación anterior no la tiene en su `.env`. */
  TRACE_MATRIX_PORT: port.default(3104),
  INTERNAL_TOKEN: z.string().min(32, 'debe tener al menos 32 caracteres'),
  DB_PATH: z.string().min(1).default('./data/atalaya.db'),
  /** Solo para llegar al gateway, que escucha en `127.0.0.1`. */
  GATEWAY_PORT: port.default(3001),
  /** Opcional: sin token, el servicio arranca y los escaneos lo informan. */
  GITHUB_TOKEN: z.string().trim().optional(),
});

export interface TraceMatrixConfig {
  port: number;
  internalToken: string;
  /** Ruta absoluta; una ruta relativa en `.env` se resuelve desde la raíz del repo. */
  dbPath: string;
  gatewayUrl: string;
  /** `null` si falta o está vacío. Nunca se registra. */
  githubToken: string | null;
}

/**
 * Lee y valida una sola vez solo las variables que este servicio necesita.
 * Es el único lugar de `trace-matrix` que toca `process.env`. Los mensajes de error
 * nombran las variables, nunca sus valores.
 */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): TraceMatrixConfig {
  const result = schema.safeParse(env);
  if (!result.success) {
    const problems = result.error.issues
      .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
      .join('; ');
    throw new Error(`Configuración inválida de trace-matrix (${problems})`);
  }
  const data = result.data;
  return {
    port: data.TRACE_MATRIX_PORT,
    internalToken: data.INTERNAL_TOKEN,
    dbPath: resolve(REPO_ROOT, data.DB_PATH),
    gatewayUrl: `http://127.0.0.1:${data.GATEWAY_PORT}`,
    githubToken: data.GITHUB_TOKEN ? data.GITHUB_TOKEN : null,
  };
}

/** Carga el `.env` de la raíz (si existe) sin pisar variables ya definidas en el entorno. */
export function loadEnvFile(): void {
  const file = resolve(REPO_ROOT, '.env');
  if (existsSync(file)) process.loadEnvFile(file);
}
