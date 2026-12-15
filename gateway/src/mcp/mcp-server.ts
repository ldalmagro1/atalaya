import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import {
  CallToolRequestSchema,
  ErrorCode,
  GetPromptRequestSchema,
  ListPromptsRequestSchema,
  ListToolsRequestSchema,
  McpError,
} from '@modelcontextprotocol/sdk/types.js';
// Solo tipos de contracts: este proceso corre desde `dist/` con Node, que no carga los
// paquetes del workspace (son TypeScript). Lo que se importa en runtime es el SDK.
import type { McpManifest } from '@atalaya/contracts';

/** Mismos valores que `MCP_CLIENT_HEADER` y `MCP_CLIENT_VALUE` de contracts (hay un test que lo verifica). */
export const CLIENT_HEADER = 'X-Atalaya-Client';
export const CLIENT_VALUE = 'mcp';
export const DEFAULT_GATEWAY_URL = 'http://127.0.0.1:3001';

export interface McpServerOptions {
  gatewayUrl?: string;
  /** Para inyectar un `fetch` falso en los tests. */
  fetchFn?: typeof fetch;
  /** Va a stderr: stdout es el protocolo MCP. Nunca recibe tokens ni cuerpos de respuesta. */
  log?: (message: string) => void;
  manifestTimeoutMs?: number;
  callTimeoutMs?: number;
}

const unreachable = (url: string) =>
  `No se pudo conectar con el gateway de Atalaya en ${url}. ¿Está corriendo? Iniciá la plataforma con «npm run dev» y volvé a intentar.`;

/** Resultado de una llamada tal como lo ve Claude. */
export interface McpCallResult {
  [key: string]: unknown;
  isError?: boolean;
  content: { type: 'text'; text: string }[];
}

/** De dónde saca el servidor MCP lo que expone: el gateway por HTTP (stdio) o desde adentro. */
export interface McpBackend {
  loadManifest(): Promise<McpManifest>;
  callTool(name: string, args: Record<string, unknown>): Promise<McpCallResult>;
}

export const errorResult = (text: string): McpCallResult => ({
  isError: true,
  content: [{ type: 'text', text }],
});

/** Traduce la respuesta de `POST /api/mcp/tools/:name` a un resultado MCP. */
export function toCallResult(status: number, body: unknown): McpCallResult {
  if (status < 200 || status >= 300) {
    return errorResult(
      body && typeof body === 'object' && 'message' in body && typeof body.message === 'string'
        ? body.message
        : `El gateway respondió ${status}.`,
    );
  }
  const result =
    body && typeof body === 'object' && 'result' in body
      ? (body as { result: unknown }).result
      : body;
  const text = typeof result === 'string' ? result : JSON.stringify(result ?? null);
  return { content: [{ type: 'text', text }] };
}

/** Un cliente liviano del gateway: lee el manifiesto y reenvía cada llamada por HTTP. */
function gatewayBackend(options: McpServerOptions): McpBackend {
  const gatewayUrl = (options.gatewayUrl ?? DEFAULT_GATEWAY_URL).replace(/\/+$/, '');
  const fetchFn = options.fetchFn ?? fetch;
  const log = options.log ?? ((message: string) => console.error(`[atalaya-mcp] ${message}`));
  const manifestTimeoutMs = options.manifestTimeoutMs ?? 10_000;
  const callTimeoutMs = options.callTimeoutMs ?? 60_000;

  async function request(path: string, init: RequestInit, timeoutMs: number): Promise<Response> {
    try {
      return await fetchFn(`${gatewayUrl}${path}`, {
        ...init,
        headers: { ...init.headers, [CLIENT_HEADER]: CLIENT_VALUE },
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      log(`El gateway no responde (${error instanceof Error ? error.name : 'error'}).`);
      throw new McpError(ErrorCode.InternalError, unreachable(gatewayUrl));
    }
  }

  async function loadManifest(): Promise<McpManifest> {
    const response = await request('/api/mcp/manifest', {}, manifestTimeoutMs);
    if (!response.ok) {
      log(`El gateway respondió ${response.status} al pedir el manifiesto.`);
      throw new McpError(
        ErrorCode.InternalError,
        `El gateway de Atalaya respondió ${response.status} al pedir las herramientas.`,
      );
    }
    return (await response.json()) as McpManifest;
  }

  return {
    loadManifest,
    async callTool(name, args) {
      let response: Response;
      try {
        response = await request(
          `/api/mcp/tools/${encodeURIComponent(name)}`,
          {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ arguments: args }),
          },
          callTimeoutMs,
        );
      } catch (error) {
        // El gateway caído se informa como resultado de la herramienta, para que Claude lo lea.
        return errorResult(error instanceof Error ? error.message : unreachable(gatewayUrl));
      }
      const body: unknown = await response.json().catch(() => null);
      if (!response.ok) log(`La herramienta ${name} falló con ${response.status}.`);
      return toCallResult(response.status, body);
    },
  };
}

/** Cada cuánto avisa el proceso stdio al gateway que sigue vivo (el gateway espera < 90 s). */
const HEARTBEAT_MS = 30_000;

/**
 * Avisa al gateway que este proceso (y con él, Claude Code) está conectado: ahora y cada
 * `intervalMs`. Un fallo no importa (el gateway puede estar apagado). Devuelve cómo detenerlo.
 */
export function startHeartbeat(
  options: McpServerOptions & { intervalMs?: number } = {},
): () => void {
  const gatewayUrl = (options.gatewayUrl ?? DEFAULT_GATEWAY_URL).replace(/\/+$/, '');
  const fetchFn = options.fetchFn ?? fetch;
  const ping = () => {
    fetchFn(`${gatewayUrl}/api/mcp/ping`, {
      method: 'POST',
      headers: { [CLIENT_HEADER]: CLIENT_VALUE },
      signal: AbortSignal.timeout(5_000),
    }).catch(() => undefined);
  };
  ping();
  const timer = setInterval(ping, options.intervalMs ?? HEARTBEAT_MS);
  // No mantiene vivo el proceso: se cierra cuando Claude Code cierra la entrada.
  timer.unref();
  return () => clearInterval(timer);
}

/** Arma el servidor MCP de stdio, que habla con el gateway en `gatewayUrl`. */
export function createMcpServer(options: McpServerOptions = {}): Server {
  return buildMcpServer(gatewayBackend(options));
}

/** El protocolo MCP, igual para stdio y para HTTP. */
export function buildMcpServer(backend: McpBackend): Server {
  const server = new Server(
    { name: 'atalaya', version: '0.0.0' },
    { capabilities: { tools: {}, prompts: {} } },
  );

  server.setRequestHandler(ListToolsRequestSchema, async () => {
    const { tools } = await backend.loadManifest();
    return {
      tools: tools.map((tool) => ({
        name: tool.name,
        description: tool.description,
        inputSchema: { type: 'object' as const, ...tool.inputSchema },
        annotations: { readOnlyHint: tool.access === 'read' },
      })),
    };
  });

  server.setRequestHandler(CallToolRequestSchema, async (call) =>
    backend.callTool(call.params.name, call.params.arguments ?? {}),
  );

  server.setRequestHandler(ListPromptsRequestSchema, async () => {
    const { prompts } = await backend.loadManifest();
    return {
      prompts: prompts.map((prompt) => ({
        name: prompt.name,
        description: prompt.description,
        arguments: prompt.arguments,
      })),
    };
  });

  server.setRequestHandler(GetPromptRequestSchema, async (call) => {
    const { prompts } = await backend.loadManifest();
    const prompt = prompts.find((candidate) => candidate.name === call.params.name);
    if (!prompt) {
      throw new McpError(ErrorCode.InvalidParams, `El prompt «${call.params.name}» no existe.`);
    }
    const values = call.params.arguments ?? {};
    const text = (prompt.text ?? prompt.description).replace(
      /\{\{(\w+)\}\}/g,
      (_match, key: string) => values[key] ?? '',
    );
    return {
      description: prompt.description,
      messages: [{ role: 'user' as const, content: { type: 'text' as const, text } }],
    };
  });

  return server;
}
