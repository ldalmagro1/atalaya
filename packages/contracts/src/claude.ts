import { z } from 'zod';
import { mcpAccessSchema, mcpPromptDefSchema, mcpToolDefSchema } from './mcp.js';
import { ToolId } from './repoConfig.js';

/**
 * Comando que registra el servidor MCP en Claude Code. Lo comparten la página `/claude` de la web,
 * el README y la guía de instalación; un test comprueba que los documentos lo contengan tal cual.
 */
export const MCP_REPO_PLACEHOLDER = '<ruta-del-repo>';
export const MCP_REGISTER_COMMAND = `claude mcp add --scope user --transport stdio atalaya -- node ${MCP_REPO_PLACEHOLDER}\\gateway\\dist\\gateway\\src\\mcp\\server.js`;

/** Una herramienta MCP tal como la muestra la web: sin el esquema de su entrada. */
export const claudeToolSchema = mcpToolDefSchema.pick({ name: true, description: true }).extend({
  access: mcpAccessSchema,
});
export type ClaudeTool = z.infer<typeof claudeToolSchema>;

export const claudePromptSchema = mcpPromptDefSchema.pick({ name: true, description: true });
export type ClaudePrompt = z.infer<typeof claudePromptSchema>;

/** Lo que expone una herramienta de Atalaya por MCP; los nombres ya llevan el prefijo del id. */
export const claudeToolGroupSchema = z.object({
  toolId: ToolId,
  tools: z.array(claudeToolSchema),
  prompts: z.array(claudePromptSchema),
});
export type ClaudeToolGroup = z.infer<typeof claudeToolGroupSchema>;

/** Respuesta de `GET /api/claude/manifest`: solo lectura, sin `inputSchema`, apta para el túnel. */
export const claudeManifestSchema = z.object({ groups: z.array(claudeToolGroupSchema) });
export type ClaudeManifest = z.infer<typeof claudeManifestSchema>;
