import type { FastifyPluginAsync } from 'fastify';
import type { ClaudeManifest, ClaudeStatus } from '@atalaya/contracts';
import { fetchDeclaration, type McpRoutesOptions } from './mcp.js';

/**
 * `GET /api/claude/manifest`: lo que cada herramienta expone por MCP, para la página de la web.
 * Es de solo lectura, no lleva el esquema de entrada y no exige `X-Atalaya-Client`, así que
 * también sirve por el túnel, donde `/api/mcp/*` no se ofrece (ADR-004).
 */
export const claudeRoutes: FastifyPluginAsync<McpRoutesOptions> = async (app, options) => {
  /** Para saber si ya hay un Claude Code conectado y no mostrar cómo conectarlo. */
  app.get('/claude/status', async (): Promise<ClaudeStatus> => ({
    connected: options.presence.connected(),
  }));

  app.get('/claude/manifest', async (request): Promise<ClaudeManifest> => {
    const declarations = await Promise.all(
      options.tools.map(async (tool) => ({
        tool,
        declaration: await fetchDeclaration(options, tool, request.log),
      })),
    );
    const groups: ClaudeManifest['groups'] = [];
    for (const { tool, declaration } of declarations) {
      // Un servicio caído se omite; la web lo avisa con la salud. Uno sin nada que exponer, también.
      if (!declaration || (declaration.tools.length === 0 && declaration.prompts.length === 0)) {
        continue;
      }
      groups.push({
        toolId: tool.id,
        tools: declaration.tools.map(({ name, description, access }) => ({
          name: `${tool.id}_${name}`,
          description,
          access,
        })),
        prompts: declaration.prompts.map(({ name, description }) => ({
          name: `${tool.id}_${name}`,
          description,
        })),
      });
    }
    return { groups };
  });
};
