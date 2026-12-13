import { z } from 'zod';
import { ToolManifest } from './tools.js';

export const PROJECT_NAME = 'Atalaya';

/** Línea que imprime cada servicio placeholder al arrancar. */
export function serviceBanner(service: string): string {
  return `[${PROJECT_NAME}] ${service} (placeholder)`;
}

/** Forma de los errores de API: `{ code, message }`. */
export const apiErrorSchema = z.object({
  code: z.string(),
  message: z.string(),
  /** Solo en límites de uso: cuándo se reinicia, en ISO 8601. */
  resetAt: z.string().optional(),
  /** Solo en `PUBLISH_TOO_LARGE`: caracteres del texto y máximo que admite GitHub. */
  chars: z.number().optional(),
  max: z.number().optional(),
  /** Solo en `CONFLICT` al aplicar un cambio al backlog (ATAL-49). */
  conflicts: z
    .array(z.object({ opIndex: z.number(), key: z.string(), fields: z.array(z.string()) }))
    .optional(),
});
export type ApiError = z.infer<typeof apiErrorSchema>;

/** Respuesta de `GET /api/health` del gateway (salud agregada). */
export const healthResponseSchema = z.object({
  ok: z.boolean(),
  tools: z.array(z.object({ id: z.string(), ok: z.boolean(), version: z.string().nullable() })),
  /** Hay un `GITHUB_TOKEN` configurado en el gateway (no dice si es válido). */
  githubConfigured: z.boolean(),
  /** Hay `JIRA_BASE_URL`, `JIRA_EMAIL` y `JIRA_API_TOKEN` en el gateway (no dice si son válidos). */
  jiraConfigured: z.boolean(),
});
export type HealthResponse = z.infer<typeof healthResponseSchema>;

/** Respuesta de `GET /api/tools` del gateway (manifiestos de las herramientas que responden). */
export const toolsResponseSchema = z.object({ tools: z.array(ToolManifest) });
export type ToolsResponse = z.infer<typeof toolsResponseSchema>;

export * from './access.js';
export * from './backlogChanges.js';
export * from './claude.js';
export * from './jiraConnection.js';
export * from './pulls.js';
export * from './repoConfig.js';
export * from './review.js';
export * from './sprintMap.js';
export * from './system.js';
export * from './tasks.js';
export * from './traceMatrix.js';
export * from './tools.js';
export * from './mcp.js';
