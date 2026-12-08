import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { z } from 'zod';

/** Raíz del repositorio: `sprint-map/src` → `..` → `..`. */
export const REPO_ROOT = resolve(import.meta.dirname, '..', '..');

const port = z.coerce.number().int().min(1).max(65535);

/** Variable opcional: vacía o solo espacios cuenta como no definida. */
const optional = <T extends z.ZodType>(type: T) =>
  z.preprocess(
    (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
    type.optional(),
  );

const schema = z.object({
  /** Con valor por defecto: una instalación anterior no la tiene en su `.env`. */
  SPRINT_MAP_PORT: port.default(3106),
  INTERNAL_TOKEN: z.string().min(32, 'debe tener al menos 32 caracteres'),
  DB_PATH: z.string().min(1).default('./data/atalaya.db'),
  /** Solo para llegar al gateway, que escucha en `127.0.0.1`. */
  GATEWAY_PORT: port.default(3001),
  /** Token de API: alternativa cuando no hay conexión OAuth. Las tres o ninguna. */
  JIRA_BASE_URL: optional(
    z
      .string()
      .trim()
      .regex(
        /^https:\/\/[a-z0-9-]+\.atlassian\.net\/?$/,
        'debe tener la forma https://<sitio>.atlassian.net',
      ),
  ),
  JIRA_EMAIL: optional(z.string().trim()),
  JIRA_API_TOKEN: optional(z.string().trim()),
  JIRA_MAX_PAGES: optional(z.coerce.number().int().min(1).max(1000)),
  JIRA_CACHE_TTL_SECONDS: optional(z.coerce.number().int().min(1).max(86_400)),
});

export interface SprintMapConfig {
  port: number;
  internalToken: string;
  /** Ruta absoluta; una ruta relativa en `.env` se resuelve desde la raíz del repo. */
  dbPath: string;
  gatewayUrl: string;
  /** Credenciales del token de API o `null` si falta alguna. Nunca se registran. */
  jiraApiToken: { baseUrl: string; email: string; apiToken: string } | null;
  jiraMaxPages: number;
  jiraCacheTtlSeconds: number;
}

/**
 * Lee y valida una sola vez solo las variables que este servicio necesita.
 * Es el único lugar de `sprint-map` que toca `process.env`. Los mensajes de error
 * nombran las variables, nunca sus valores.
 */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): SprintMapConfig {
  const result = schema.safeParse(env);
  if (!result.success) {
    const problems = result.error.issues
      .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
      .join('; ');
    throw new Error(`Configuración inválida de sprint-map (${problems})`);
  }
  const data = result.data;
  const { JIRA_BASE_URL: baseUrl, JIRA_EMAIL: email, JIRA_API_TOKEN: apiToken } = data;
  return {
    port: data.SPRINT_MAP_PORT,
    internalToken: data.INTERNAL_TOKEN,
    dbPath: resolve(REPO_ROOT, data.DB_PATH),
    gatewayUrl: `http://127.0.0.1:${data.GATEWAY_PORT}`,
    jiraApiToken:
      baseUrl && email && apiToken
        ? { baseUrl: baseUrl.replace(/\/$/, ''), email, apiToken }
        : null,
    jiraMaxPages: data.JIRA_MAX_PAGES ?? 20,
    jiraCacheTtlSeconds: data.JIRA_CACHE_TTL_SECONDS ?? 300,
  };
}

/** Carga el `.env` de la raíz (si existe) sin pisar variables ya definidas en el entorno. */
export function loadEnvFile(): void {
  const file = resolve(REPO_ROOT, '.env');
  if (existsSync(file)) process.loadEnvFile(file);
}
