import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { createMcpServer, DEFAULT_GATEWAY_URL, startHeartbeat } from './mcp-server.js';

/** Proceso MCP (transporte stdio). Los logs van a stderr: stdout es el protocolo. */
const gatewayUrl = process.env['ATALAYA_GATEWAY_URL'] || DEFAULT_GATEWAY_URL;
const server = createMcpServer({ gatewayUrl });
await server.connect(new StdioServerTransport());
startHeartbeat({ gatewayUrl });
console.error('[atalaya-mcp] Servidor MCP listo (stdio).');
