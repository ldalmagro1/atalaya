import { z } from 'zod';
import { PUBLIC_HOSTNAME_PLACEHOLDER, publicOrigin } from './access.js';
import { mcpAccessSchema, mcpPromptDefSchema, mcpToolDefSchema } from './mcp.js';
import { ToolId } from './repoConfig.js';

/**
 * Comando que registra el servidor MCP en Claude Code. Lo comparten la página `/claude` de la web,
 * el README y la guía de instalación; un test comprueba que los documentos lo contengan tal cual.
 */
export const MCP_REPO_PLACEHOLDER = '<ruta-del-repo>';
export const MCP_REGISTER_COMMAND = `claude mcp add --scope user --transport stdio atalaya -- node ${MCP_REPO_PLACEHOLDER}\\gateway\\dist\\gateway\\src\\mcp\\server.js`;

/** Ruta del MCP por HTTP en el gateway, la única de MCP que se ofrece por el dominio publicado. */
export const MCP_HTTP_PATH = '/mcp';
/** Con el marcador del dominio: cada instalación pone el suyo (`PUBLIC_HOSTNAME`). */
export const MCP_REMOTE_URL = `${publicOrigin(PUBLIC_HOSTNAME_PLACEHOLDER)}${MCP_HTTP_PATH}`;

/**
 * Comando para registrar el MCP en otra computadora. La sesión (Managed OAuth de Cloudflare Access)
 * se inicia después desde `/mcp`. No lleva ningún secreto; lo comparten la web y los documentos.
 */
export const MCP_REMOTE_REGISTER_COMMAND = `claude mcp add --scope user --transport http atalaya ${MCP_REMOTE_URL}`;

/** El comando remoto con el dominio de la instalación en lugar del marcador. */
export const mcpRemoteRegisterCommand = (hostname: string): string =>
  MCP_REMOTE_REGISTER_COMMAND.replace(PUBLIC_HOSTNAME_PLACEHOLDER, hostname);

/** Respuesta de `GET /api/claude/status`: si algún Claude Code está conectado al MCP ahora. */
export const claudeStatusSchema = z.object({ connected: z.boolean() });
export type ClaudeStatus = z.infer<typeof claudeStatusSchema>;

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
