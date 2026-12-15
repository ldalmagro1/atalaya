import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { ErrorCode, McpError } from '@modelcontextprotocol/sdk/types.js';
import type { FastifyPluginAsync, FastifyRequest } from 'fastify';
import { MCP_HTTP_PATH, mcpCallBodySchema } from '@atalaya/contracts';
import { AppError } from '@atalaya/core';
import { buildMcpServer, errorResult, toCallResult, type McpBackend } from '../mcp/mcp-server.js';
import { createMcpGateway, type McpRoutesOptions } from './mcp.js';

/** Cabeceras que necesita el transporte; las credenciales ya las comprobó el control de acceso. */
const PROTOCOL_HEADERS = ['accept', 'content-type', 'mcp-protocol-version'];

const UNEXPECTED = 'El gateway de Atalaya no pudo atender el pedido.';

/**
 * MCP por HTTP (Streamable HTTP) en `/mcp`, para Claude Code desde otra computadora. Exige el JWT
 * de la aplicación de Access de `/mcp` (lo comprueba `registerAccessGuard`). No guarda sesiones:
 * cada pedido se responde con JSON, sin dejar conexiones abiertas a través del túnel.
 */
export const mcpHttpRoutes: FastifyPluginAsync<McpRoutesOptions> = async (app, options) => {
  const gateway = createMcpGateway(options);

  function backendFor(request: FastifyRequest): McpBackend {
    // Solo los mensajes de `AppError` salen del gateway; de otro error queda el nombre en el log.
    const explain = (error: unknown): string => {
      if (error instanceof AppError) return error.message;
      request.log.error(
        { reason: error instanceof Error ? error.name : 'unknown' },
        'Error en el MCP por HTTP',
      );
      return UNEXPECTED;
    };
    return {
      async loadManifest() {
        try {
          return (await gateway.buildManifest(request.log)).manifest;
        } catch (error) {
          throw new McpError(ErrorCode.InternalError, explain(error));
        }
      },
      async callTool(name, args) {
        try {
          const body = mcpCallBodySchema.parse({ arguments: args });
          const result = await gateway.callOwner(name, body.arguments, request.log);
          return toCallResult(result.status, result.body);
        } catch (error) {
          return errorResult(explain(error));
        }
      },
    };
  }

  app.post(MCP_HTTP_PATH, async (request, reply) => {
    options.presence.touch();
    const server = buildMcpServer(backendFor(request));
    const transport = new WebStandardStreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });
    const headers = new Headers();
    for (const name of PROTOCOL_HEADERS) {
      const value = request.headers[name];
      if (typeof value === 'string') headers.set(name, value);
    }
    try {
      await server.connect(transport);
      // El cuerpo ya viene parseado; la URL solo hace falta para armar el `Request`.
      const response = await transport.handleRequest(
        new Request(`http://127.0.0.1${MCP_HTTP_PATH}`, { method: 'POST', headers }),
        { parsedBody: request.body },
      );
      const contentType = response.headers.get('content-type');
      if (contentType) reply.header('content-type', contentType);
      return await reply
        .code(response.status)
        .header('cache-control', 'no-store')
        .send(await response.text());
    } finally {
      await server.close();
    }
  });

  // Sin sesiones no hay flujo que abrir (`GET`) ni sesión que cerrar (`DELETE`).
  app.route({
    method: ['GET', 'PUT', 'PATCH', 'DELETE'],
    url: MCP_HTTP_PATH,
    handler: async (_request, reply) =>
      reply
        .code(405)
        .header('allow', 'POST')
        .send({ code: 'METHOD_NOT_ALLOWED', message: 'El MCP por HTTP solo admite POST.' }),
  });
};
