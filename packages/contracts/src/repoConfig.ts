import { z } from 'zod';
import { TaskBoard, TaskStatus } from './tasks.js';

/** Id de herramienta: minúsculas, números y guion bajo (igual que en el gateway). */
export const ToolId = z.string().regex(/^[a-z][a-z0-9_]*$/);

/** Sección de una herramienta. El contenido de `settings` lo valida el servicio de esa herramienta. */
export const ToolConfig = z.object({
  enabled: z.boolean(),
  settings: z.record(z.string(), z.unknown()),
});
export type ToolConfig = z.infer<typeof ToolConfig>;

/** Clave de un proyecto de Jira, p. ej. `ATAL`. */
export const JiraProjectKey = z.string().regex(/^[A-Z][A-Z0-9]+$/);

/** Tipo de vínculo que cuenta como bloqueo si no se elige otro. */
export const DEFAULT_BLOCK_LINK_TYPE = 'Blocks';

export const MAX_JIRA_ID_PATTERN_CHARS = 200;

/** Formato de ID por defecto: la clave del proyecto, un guion y un número. */
export function defaultJiraIdPattern(projectKey: string): string {
  return `^${projectKey}-\\d+$`;
}

function isRegExp(pattern: string): boolean {
  try {
    new RegExp(pattern);
    return true;
  } catch {
    return false;
  }
}

/** Formato de ID de un issue, como expresión regular. */
export const JiraIdPattern = z
  .string()
  .min(1)
  .max(MAX_JIRA_ID_PATTERN_CHARS, `No puede superar los ${MAX_JIRA_ID_PATTERN_CHARS} caracteres.`)
  .refine(isRegExp, 'No es una expresión regular válida.');

const jiraName = z.string().min(1).max(255);

/**
 * Vínculo de un repositorio con Jira y las particularidades de la instancia. Todo salvo
 * `projectKey` tiene valor por defecto, así que lo guardado antes sigue siendo válido.
 */
export const JiraConfig = z
  .object({
    projectKey: JiraProjectKey,
    /** Tablero de donde salen los sprints. */
    boardId: z
      .string()
      .regex(/^[1-9]\d{0,17}$/)
      .nullable()
      .default(null),
    /** Campo personalizado de puntos; cambia en cada instancia. */
    storyPointsField: z
      .string()
      .regex(/^[A-Za-z][A-Za-z0-9_]{0,99}$/)
      .nullable()
      .default(null),
    blockLinkType: jiraName.default(DEFAULT_BLOCK_LINK_TYPE),
    /** Estados que cuentan como terminados; vacío usa la categoría `done`. */
    doneStatuses: z.array(jiraName).max(100).default([]),
    idPattern: JiraIdPattern.optional(),
    /** Habilita el servicio de escritura en Jira (ATAL-49). */
    writeEnabled: z.boolean().default(false),
  })
  .transform((jira) => ({
    ...jira,
    idPattern: jira.idPattern ?? defaultJiraIdPattern(jira.projectKey),
  }));
export type JiraConfig = z.infer<typeof JiraConfig>;

/** Configuración de Jira recién vinculada: todo por defecto, sin escritura. */
export function defaultJiraConfig(projectKey: string): JiraConfig {
  return JiraConfig.parse({ projectKey });
}

/** Máximo del contexto de un repositorio. */
export const MAX_REPO_CONTEXT_CHARS = 50_000;

/** Máximo de la descripción de un repositorio. */
export const MAX_REPO_DESCRIPTION_CHARS = 5_000;

/** Contexto con el que nace un repositorio. */
export const REPO_CONTEXT_TEMPLATE = `# Contexto del repositorio

## Arquitectura
(Describe capas, módulos principales y cómo se relacionan.)

## Convenciones
(Nombres, estructura de carpetas, manejo de errores, estilo de tests, lo que el equipo exige.)

## Decisiones de diseño
(Decisiones tomadas y su motivo. Qué NO hay que cambiar sin discutirlo.)

## Reglas de dominio
(Invariantes del negocio que el código debe respetar siempre.)

## Zonas frágiles
(Partes del código que se rompen fácil, tienen deuda técnica o requieren cuidado extra.)
`;

/** Configuración de un repositorio, con una sección por herramienta en `tools`. */
export const RepoConfig = z.object({
  version: z.literal(1),
  github: z.object({ defaultBranch: z.string().nullable() }),
  /**
   * Lo que conviene saber del repositorio, en Markdown. Es de la plataforma: las herramientas lo
   * leen y solo se escribe desde la web.
   */
  context: z
    .string()
    .max(MAX_REPO_CONTEXT_CHARS, `No puede superar los ${MAX_REPO_CONTEXT_CHARS} caracteres.`),
  /** Texto que la página del repo muestra cuando no hay un `README.md`. */
  description: z
    .string()
    .max(
      MAX_REPO_DESCRIPTION_CHARS,
      `No puede superar los ${MAX_REPO_DESCRIPTION_CHARS} caracteres.`,
    )
    .optional(),
  jira: JiraConfig.nullable(),
  tools: z.record(ToolId, ToolConfig),
});
export type RepoConfig = z.infer<typeof RepoConfig>;

/**
 * Una herramienta sin sección guardada está habilitada: solo la apaga `enabled: false`. Lo usan el
 * gateway y las herramientas que leen la configuración de un repo.
 */
export function isToolEnabled(config: Pick<RepoConfig, 'tools'>, toolId: string): boolean {
  return config.tools[toolId]?.enabled ?? true;
}

/** Configuración de un repo recién dado de alta. */
export function defaultRepoConfig(): RepoConfig {
  return {
    version: 1,
    github: { defaultBranch: null },
    context: REPO_CONTEXT_TEMPLATE,
    jira: null,
    tools: {},
  };
}

/** Dueño en GitHub: letras, números y guiones, hasta 39 caracteres. */
export const RepoOwner = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9-]{0,38}$/);

/** Nombre de repo en GitHub: letras, números, `.`, `_` y `-`, hasta 100; sin `.` ni `..`. */
export const RepoName = z
  .string()
  .regex(/^[A-Za-z0-9._-]{1,100}$/)
  .refine((name) => name !== '.' && name !== '..');

/** Body de `POST /api/repos`. */
export const CreateRepoBody = z.object({ owner: RepoOwner, name: RepoName });
export type CreateRepoBody = z.infer<typeof CreateRepoBody>;

/** Repo con su configuración parseada (detalle, lista y ruta interna). */
export const Repo = z.object({
  id: z.number().int().positive(),
  owner: z.string(),
  name: z.string(),
  config: RepoConfig,
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Repo = z.infer<typeof Repo>;

/** Respuesta de `GET /api/repos`. */
export const RepoListResponse = z.object({ repos: z.array(Repo) });
export type RepoListResponse = z.infer<typeof RepoListResponse>;

/** Respuesta de `GET /api/github/status`. */
export const GitHubStatus = z.object({
  configured: z.boolean(),
  valid: z.boolean(),
  login: z.string().nullable(),
});
export type GitHubStatus = z.infer<typeof GitHubStatus>;

/** Respuesta de `GET /api/repos/:id/readme`; `null` si no hay un `README.md` legible. */
export const RepoReadme = z.object({ content: z.string().nullable() });
export type RepoReadme = z.infer<typeof RepoReadme>;

/** Respuesta de `GET /api/repos/:id/branches`: las ramas de origin; `truncated` si hay más. */
export const RepoBranches = z.object({
  branches: z.array(z.string()),
  truncated: z.boolean(),
});
export type RepoBranches = z.infer<typeof RepoBranches>;

/** Respuesta de `POST /api/repos/:id/github/check`. */
export const RepoCheckResult = z.object({
  ok: z.boolean(),
  repoFound: z.boolean(),
  canReadPulls: z.boolean(),
  canReadContents: z.boolean(),
  /** El permiso de escritura no se puede comprobar sin escribir. */
  canWritePulls: z.literal('unverified'),
  defaultBranch: z.string(),
  message: z.string(),
});
export type RepoCheckResult = z.infer<typeof RepoCheckResult>;

/**
 * Body opcional de `POST /api/repos/:id/jira/check`: la clave a comprobar sin guardarla. Sin ella
 * se comprueba la vinculada. Estricto, para que un campo mal escrito no compruebe otra cosa.
 */
export const JiraCheckBody = z.strictObject({ projectKey: JiraProjectKey.optional() });
export type JiraCheckBody = z.infer<typeof JiraCheckBody>;

/** Respuesta de `POST /api/repos/:id/jira/check`. */
export const JiraCheckResult = z.object({
  ok: z.boolean(),
  projectKey: z.string(),
  projectName: z.string(),
  message: z.string(),
});
export type JiraCheckResult = z.infer<typeof JiraCheckResult>;

/** Respuesta de `GET /api/repos/:id/jira/options`: lo que se puede elegir en la configuración. */
export const JiraOptionsResponse = z.object({
  boards: z.array(TaskBoard),
  /** El campo «Story point estimate», de donde salen los puntos; `null` si Jira no lo tiene. */
  pointsField: z.object({ id: z.string(), name: z.string() }).nullable(),
  linkTypes: z.array(z.object({ name: z.string(), inward: z.string(), outward: z.string() })),
  /** Estados del proyecto, sin repetir. */
  statuses: z.array(TaskStatus),
});
export type JiraOptionsResponse = z.infer<typeof JiraOptionsResponse>;
