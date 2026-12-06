import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { z } from 'zod';

/** Raíz del repositorio: `pr-reviewer/src` → `..` → `..`. */
export const REPO_ROOT = resolve(import.meta.dirname, '..', '..');

const port = z.coerce.number().int().min(1).max(65535);

/** URL `http` o `https` sin barra final, a la que se le agrega la ruta de un informe. */
const webUrl = z
  .string()
  .trim()
  .refine((value) => /^https?:\/\/[^\s?#]+$/i.test(value) && URL.canParse(value), {
    message: 'debe ser una URL http o https, sin consulta ni fragmento',
  })
  .refine((value) => !value.endsWith('/'), { message: 'no debe terminar en «/»' });

const schema = z.object({
  PR_REVIEWER_PORT: port,
  INTERNAL_TOKEN: z.string().min(32, 'debe tener al menos 32 caracteres'),
  DB_PATH: z.string().min(1).default('./data/atalaya.db'),
  /** Solo para llegar al gateway, que escucha en `127.0.0.1`. */
  GATEWAY_PORT: port.default(3001),
  /** Opcional: sin token, el servicio arranca y las rutas de GitHub lo informan. */
  GITHUB_TOKEN: z.string().trim().optional(),
  MAX_FILE_CHARS: z.coerce.number().int().positive().default(30_000),
  MAX_INPUT_CHARS: z.coerce.number().int().positive().default(300_000),
  /** Origen que sirve la web. Vacía, se usa el de desarrollo. */
  WEB_BASE_URL: z.preprocess(
    (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
    webUrl.default('http://127.0.0.1:5173'),
  ),
});

export interface PrReviewerConfig {
  port: number;
  internalToken: string;
  /** Ruta absoluta; una ruta relativa en `.env` se resuelve desde la raíz del repo. */
  dbPath: string;
  gatewayUrl: string;
  /** Token de GitHub (fine-grained PAT) o `null` si no está configurado. Nunca se registra. */
  githubToken: string | null;
  /** Máximo del contenido completo de cada archivo que se entrega para revisar. */
  maxFileChars: number;
  /** Máximo del texto completo de un PR; si lo supera no se entrega nada. */
  warnInputChars: number;
  /** Base de la URL del informe de una revisión, sin barra final. */
  webBaseUrl: string;
}

/**
 * Lee y valida una sola vez solo las variables que este servicio necesita.
 * Es el único lugar de `pr-reviewer` que toca `process.env`. Los mensajes de error
 * nombran las variables, nunca sus valores.
 */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): PrReviewerConfig {
  const result = schema.safeParse(env);
  if (!result.success) {
    const problems = result.error.issues
      .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
      .join('; ');
    throw new Error(`Configuración inválida de pr-reviewer (${problems})`);
  }
  const {
    PR_REVIEWER_PORT,
    INTERNAL_TOKEN,
    DB_PATH,
    GATEWAY_PORT,
    GITHUB_TOKEN,
    MAX_FILE_CHARS,
    MAX_INPUT_CHARS,
    WEB_BASE_URL,
  } = result.data;
  return {
    port: PR_REVIEWER_PORT,
    internalToken: INTERNAL_TOKEN,
    dbPath: resolve(REPO_ROOT, DB_PATH),
    gatewayUrl: `http://127.0.0.1:${GATEWAY_PORT}`,
    githubToken: GITHUB_TOKEN || null,
    maxFileChars: MAX_FILE_CHARS,
    warnInputChars: MAX_INPUT_CHARS,
    webBaseUrl: WEB_BASE_URL,
  };
}

/** Carga el `.env` de la raíz (si existe) sin pisar variables ya definidas en el entorno. */
export function loadEnvFile(): void {
  const file = resolve(REPO_ROOT, '.env');
  if (existsSync(file)) process.loadEnvFile(file);
}
