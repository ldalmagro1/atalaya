import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { z } from 'zod';
import {
  DEFAULT_UPDATE_TIME,
  publicHostnameSchema,
  updateRepoSchema,
  updateTimeSchema,
} from '@atalaya/contracts';
import type { AccessConfig } from './access.js';
import type { JiraOAuthSettings } from './jira/connection.js';
import { JIRA_TOKEN_FILE } from './jira/token-file.js';

/** Orígenes con CORS por defecto: la web en desarrollo (ADR-001). */
export const DEFAULT_ALLOWED_ORIGINS: readonly string[] = [
  'http://127.0.0.1:5173',
  'http://localhost:5173',
];

/** Raíz del repositorio: `gateway/src` → `..` → `..`. */
export const REPO_ROOT = resolve(import.meta.dirname, '..', '..');

const port = z.coerce.number().int().min(1).max(65535);

/** Variable opcional: vacía o solo espacios cuenta como no definida. */
const optional = <T extends z.ZodType>(type: T) =>
  z.preprocess(
    (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
    type.optional(),
  );

const schema = z.object({
  GATEWAY_PORT: port.default(3001),
  INTERNAL_TOKEN: z
    .string({ error: 'es obligatorio' })
    .min(32, 'debe tener al menos 32 caracteres'),
  DB_PATH: z.string().min(1).default('./data/atalaya.db'),
  PR_REVIEWER_PORT: port.default(3101),
  SPRINT_MAP_PORT: port.default(3106),
  TRACE_MATRIX_PORT: port.default(3104),
  /** `1` en producción (lo pone `npm start`): el gateway sirve `web/dist`. */
  SERVE_WEB: optional(z.enum(['0', '1'], { error: 'debe ser 0 o 1' })),
  /** Opcional: sin token, el gateway arranca y las rutas de GitHub lo informan. */
  GITHUB_TOKEN: z.string().optional(),
  /** Opcionales: sin las tres, el gateway arranca y `jira/check` informa que falta configurar. */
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
  /** App OAuth de Jira (ATAL-96): con las dos, la web ofrece «Conectar con Jira». */
  JIRA_OAUTH_CLIENT_ID: optional(z.string().trim()),
  JIRA_OAUTH_CLIENT_SECRET: optional(z.string().trim()),
  /** Origen que sirve la web: el callback de OAuth y la vuelta salen de aquí. */
  /** Se valida solo con OAuth configurado: sin él, el gateway no la usa. */
  WEB_BASE_URL: optional(z.string().trim()),
  /** Tope de páginas de una búsqueda en Jira (ATAL-46), para no recorrer backlogs enormes. */
  JIRA_MAX_PAGES: optional(z.coerce.number().int().min(1).max(1000)),
  /** Vencimiento, en segundos, de los issues y sprints abiertos en la caché de Jira (ATAL-48). */
  JIRA_CACHE_TTL_SECONDS: optional(z.coerce.number().int().min(1).max(86_400)),
  /** Cloudflare Access (ADR-004): las dos activan el acceso público; sin ninguna, es solo local. */
  ACCESS_TEAM_DOMAIN: optional(
    z
      .string()
      .trim()
      .regex(
        /^[a-z0-9-]+\.cloudflareaccess\.com$/,
        'debe tener la forma <equipo>.cloudflareaccess.com',
      ),
  ),
  ACCESS_AUD: optional(
    z
      .string()
      .trim()
      .regex(/^[A-Za-z0-9]{32,128}$/, 'debe ser la etiqueta AUD de la aplicación de Access'),
  ),
  /** MCP por HTTP: AUD de la aplicación de Access de `/mcp`. Opcional; sin ella queda cerrado. */
  ACCESS_MCP_AUD: optional(
    z
      .string()
      .trim()
      .regex(/^[A-Za-z0-9]{32,128}$/, 'debe ser la etiqueta AUD de la aplicación de Access'),
  ),
  /** Único correo que admite el acceso público; sin él queda cerrado. */
  ACCESS_ALLOWED_EMAIL: optional(z.string().trim().pipe(z.email('debe ser un correo'))),
  /** Dominio publicado (ADR-004). Obligatorio con Access; sin Access no se usa. */
  PUBLIC_HOSTNAME: optional(z.string().trim().toLowerCase().pipe(publicHostnameSchema)),
  /** Orígenes con CORS, separados por comas. Vacía usa los de desarrollo. */
  ALLOWED_ORIGINS: optional(z.string().transform((value, ctx) => parseOrigins(value, ctx))),
  /** Repositorio `owner/name` contra cuyo `main` se compara la versión instalada. */
  UPDATE_REPO: optional(z.string().trim().pipe(updateRepoSchema)),
  /** Hora de la corrida diaria del actualizador. */
  UPDATE_TIME: optional(z.string().trim().pipe(updateTimeSchema)),
});

/** URL `http` o `https` sin barra final, a la que se le agrega una ruta. */
const webUrl = z
  .string()
  .refine((value) => /^https?:\/\/[^\s?#]+$/i.test(value) && URL.canParse(value), {
    message: 'debe ser una URL http o https, sin consulta ni fragmento',
  })
  .refine((value) => !value.endsWith('/'), { message: 'no debe terminar en «/»' });

function oauthWebUrl(value = 'http://127.0.0.1:5173'): string {
  const result = webUrl.safeParse(value);
  if (result.success) return result.data;
  const problems = result.error.issues.map((issue) => issue.message).join('; ');
  throw new Error(`Configuración inválida del gateway (WEB_BASE_URL: ${problems})`);
}

/** Cada origen es `http(s)://host[:puerto]`, sin ruta ni barra final. */
function parseOrigins(value: string, ctx: z.RefinementCtx): string[] {
  const origins: string[] = [];
  for (const raw of value.split(',')) {
    const item = raw.trim();
    if (item === '') continue;
    let origin: string | null = null;
    try {
      const url = new URL(item);
      if ((url.protocol === 'http:' || url.protocol === 'https:') && url.origin === item) {
        origin = url.origin;
      }
    } catch {
      // Cae al mensaje de abajo.
    }
    if (origin === null) {
      ctx.addIssue({
        code: 'custom',
        message: 'cada origen debe tener la forma https://dominio o http://host:puerto, sin ruta',
      });
      return z.NEVER;
    }
    origins.push(origin);
  }
  return origins;
}

/** Credenciales de Jira del gateway. */
export interface JiraCredentials {
  readonly baseUrl: string;
  readonly email: string;
  readonly apiToken: string;
  /** Tope de páginas por búsqueda (`JIRA_MAX_PAGES`). */
  readonly maxPages?: number;
  /** Vencimiento de la caché de Jira (`JIRA_CACHE_TTL_SECONDS`). */
  readonly cacheTtlSeconds?: number;
}

/** Topes de lectura y caché de Jira, valgan las credenciales que valgan. */
export interface JiraLimits {
  readonly maxPages?: number;
  readonly cacheTtlSeconds?: number;
}

export interface GatewayConfig {
  /** App OAuth de Jira, o `null` si falta el id o el secreto. El secreto nunca se registra. */
  readonly jiraOAuth: JiraOAuthSettings | null;
  /** Está definida una sola de las dos variables de OAuth: se avisa al arrancar. */
  readonly jiraOAuthIncomplete: boolean;
  readonly jiraLimits: JiraLimits;
  readonly port: number;
  readonly internalToken: string;
  /** Ruta absoluta; una ruta relativa en `.env` se resuelve desde la raíz del repo. */
  readonly dbPath: string;
  /** Carpeta de la web compilada si el gateway debe servirla; si no, `null`. */
  readonly webDir: string | null;
  /** Puerto de cada herramienta registrada, por id. */
  readonly toolPorts: Readonly<Record<string, number>>;
  /** Token de GitHub (fine-grained PAT) o `null` si no está configurado. Nunca se registra. */
  readonly githubToken: string | null;
  /** Credenciales de Jira o `null` si falta alguna de las tres variables. Nunca se registran. */
  readonly jira: JiraCredentials | null;
  /** Datos de Cloudflare Access o `null` si la instalación es solo local. */
  readonly access: AccessConfig | null;
  /** Orígenes con CORS (los de desarrollo por defecto); con Access se suma el publicado. */
  readonly allowedOrigins: readonly string[];
  /** Repositorio `{ owner, name }` de la comparación de versión, o `null` si no está configurado. */
  readonly updateRepo: { readonly owner: string; readonly name: string } | null;
  /** Hora de la corrida diaria del actualizador (HH:MM). */
  readonly updateTime: string;
}

/**
 * Lee y valida una sola vez solo las variables del gateway y devuelve un objeto inmutable.
 * Es el único lugar del gateway que toca `process.env`. Los mensajes de error nombran las
 * variables, nunca sus valores.
 */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): GatewayConfig {
  const result = schema.safeParse(env);
  if (!result.success) {
    const problems = result.error.issues
      .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
      .join('; ');
    throw new Error(`Configuración inválida del gateway (${problems})`);
  }
  const {
    GATEWAY_PORT,
    INTERNAL_TOKEN,
    DB_PATH,
    PR_REVIEWER_PORT,
    SPRINT_MAP_PORT,
    TRACE_MATRIX_PORT,
    SERVE_WEB,
    GITHUB_TOKEN,
    JIRA_BASE_URL,
    JIRA_EMAIL,
    JIRA_API_TOKEN,
    JIRA_OAUTH_CLIENT_ID,
    JIRA_OAUTH_CLIENT_SECRET,
    WEB_BASE_URL,
    JIRA_MAX_PAGES,
    JIRA_CACHE_TTL_SECONDS,
    ACCESS_TEAM_DOMAIN,
    ACCESS_AUD,
    ACCESS_MCP_AUD,
    ACCESS_ALLOWED_EMAIL,
    PUBLIC_HOSTNAME,
    ALLOWED_ORIGINS,
    UPDATE_REPO,
    UPDATE_TIME,
  } = result.data;
  // Con una sola, alguien creyó publicar con control de acceso: mejor no arrancar.
  if (Boolean(ACCESS_TEAM_DOMAIN) !== Boolean(ACCESS_AUD)) {
    throw new Error(
      'Configuración inválida del gateway (ACCESS_TEAM_DOMAIN y ACCESS_AUD: van las dos o ninguna)',
    );
  }
  if (ACCESS_AUD && !PUBLIC_HOSTNAME) {
    throw new Error(
      'Configuración inválida del gateway (PUBLIC_HOSTNAME: es obligatorio con ACCESS_TEAM_DOMAIN y ACCESS_AUD)',
    );
  }
  if (PUBLIC_HOSTNAME && !ACCESS_AUD) {
    throw new Error(
      'Configuración inválida del gateway (PUBLIC_HOSTNAME: exige ACCESS_TEAM_DOMAIN y ACCESS_AUD)',
    );
  }
  if (ACCESS_MCP_AUD && !ACCESS_AUD) {
    throw new Error(
      'Configuración inválida del gateway (ACCESS_MCP_AUD: exige ACCESS_TEAM_DOMAIN y ACCESS_AUD)',
    );
  }
  if (ACCESS_ALLOWED_EMAIL && !ACCESS_AUD) {
    throw new Error(
      'Configuración inválida del gateway (ACCESS_ALLOWED_EMAIL: exige ACCESS_TEAM_DOMAIN y ACCESS_AUD)',
    );
  }
  // Con la misma etiqueta, el token del MCP serviría para toda la API.
  if (ACCESS_MCP_AUD && ACCESS_MCP_AUD === ACCESS_AUD) {
    throw new Error(
      'Configuración inválida del gateway (ACCESS_MCP_AUD: debe ser distinta de ACCESS_AUD)',
    );
  }
  const access =
    ACCESS_TEAM_DOMAIN && ACCESS_AUD && PUBLIC_HOSTNAME
      ? Object.freeze({
          publicHostname: PUBLIC_HOSTNAME,
          teamDomain: ACCESS_TEAM_DOMAIN,
          audience: ACCESS_AUD,
          mcpAudience: ACCESS_MCP_AUD ?? null,
          allowedEmail: ACCESS_ALLOWED_EMAIL ?? null,
        })
      : null;
  const jira =
    JIRA_BASE_URL && JIRA_EMAIL && JIRA_API_TOKEN
      ? Object.freeze({
          baseUrl: JIRA_BASE_URL.replace(/\/$/, ''),
          email: JIRA_EMAIL,
          apiToken: JIRA_API_TOKEN,
          maxPages: JIRA_MAX_PAGES ?? 20,
          cacheTtlSeconds: JIRA_CACHE_TTL_SECONDS ?? 300,
        })
      : null;
  return Object.freeze({
    port: GATEWAY_PORT,
    internalToken: INTERNAL_TOKEN,
    dbPath: resolve(REPO_ROOT, DB_PATH),
    webDir: SERVE_WEB === '1' ? resolve(REPO_ROOT, 'web', 'dist') : null,
    toolPorts: Object.freeze({
      pr_reviewer: PR_REVIEWER_PORT,
      sprint_map: SPRINT_MAP_PORT,
      trace_matrix: TRACE_MATRIX_PORT,
    }),
    githubToken: GITHUB_TOKEN?.trim() ? GITHUB_TOKEN.trim() : null,
    jira,
    jiraOAuth:
      JIRA_OAUTH_CLIENT_ID && JIRA_OAUTH_CLIENT_SECRET
        ? Object.freeze({
            clientId: JIRA_OAUTH_CLIENT_ID,
            clientSecret: JIRA_OAUTH_CLIENT_SECRET,
            webBaseUrl: oauthWebUrl(WEB_BASE_URL),
            tokenPath: join(dirname(resolve(REPO_ROOT, DB_PATH)), JIRA_TOKEN_FILE),
          })
        : null,
    jiraOAuthIncomplete: Boolean(JIRA_OAUTH_CLIENT_ID) !== Boolean(JIRA_OAUTH_CLIENT_SECRET),
    jiraLimits: Object.freeze({
      maxPages: JIRA_MAX_PAGES ?? 20,
      cacheTtlSeconds: JIRA_CACHE_TTL_SECONDS ?? 300,
    }),
    access,
    allowedOrigins: Object.freeze(
      ALLOWED_ORIGINS && ALLOWED_ORIGINS.length > 0
        ? ALLOWED_ORIGINS
        : [...DEFAULT_ALLOWED_ORIGINS],
    ),
    updateRepo: UPDATE_REPO
      ? Object.freeze({
          owner: UPDATE_REPO.slice(0, UPDATE_REPO.indexOf('/')),
          name: UPDATE_REPO.slice(UPDATE_REPO.indexOf('/') + 1),
        })
      : null,
    updateTime: UPDATE_TIME ?? DEFAULT_UPDATE_TIME,
  });
}

/** Carga el `.env` de la raíz (si existe) sin pisar variables ya definidas en el entorno. */
export function loadEnvFile(): void {
  const file = resolve(REPO_ROOT, '.env');
  if (existsSync(file)) process.loadEnvFile(file);
}
