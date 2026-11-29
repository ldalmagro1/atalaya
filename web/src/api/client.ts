import {
  GitHubStatus,
  Repo,
  RepoCheckResult,
  RepoDetailView,
  RepoListResponse,
  apiErrorSchema,
  healthResponseSchema,
  toolsResponseSchema,
  type ApiError,
  type CreateRepoBody,
  type HealthResponse,
  type ToolsResponse,
} from '@atalaya/contracts';
import type { ZodType } from 'zod';

/** Error de API con la forma `{ code, message }` y el estado HTTP (0 si no hubo respuesta). */
export class ApiRequestError extends Error {
  readonly code: string;
  readonly status: number;
  /** Solo en límites de uso: cuándo se reinicia, en ISO 8601. */
  readonly resetAt?: string;

  constructor(error: ApiError, status: number) {
    super(error.message);
    this.name = 'ApiRequestError';
    this.code = error.code;
    this.status = status;
    this.resetAt = error.resetAt;
  }
}

/** Toda la web habla solo con el gateway, por rutas relativas `/api/...` (proxy de Vite en dev). */
const API_BASE = '/api';

interface RequestOptions {
  method: 'GET' | 'POST' | 'PUT' | 'DELETE';
  body?: unknown;
  signal?: AbortSignal;
}

/** Hace el pedido y devuelve el cuerpo de una respuesta correcta (`undefined` si no es JSON). */
async function send(path: string, { method, body, signal }: RequestOptions) {
  // Sin body no se declara `content-type`: Fastify rechaza un JSON vacío.
  const headers: Record<string, string> = { accept: 'application/json' };
  if (body !== undefined) headers['content-type'] = 'application/json';

  let response: Response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal,
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error;
    throw new ApiRequestError(
      { code: 'NETWORK_ERROR', message: 'No se pudo conectar con el gateway.' },
      0,
    );
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    payload = undefined;
  }

  if (!response.ok) {
    const parsedError = apiErrorSchema.safeParse(payload);
    throw new ApiRequestError(
      parsedError.success
        ? parsedError.data
        : { code: 'HTTP_ERROR', message: `El gateway respondió ${response.status}.` },
      response.status,
    );
  }
  return { payload, status: response.status };
}

async function request<T>(path: string, schema: ZodType<T>, options: RequestOptions): Promise<T> {
  const { payload, status } = await send(path, options);
  const parsed = schema.safeParse(payload);
  if (!parsed.success) {
    throw new ApiRequestError(
      { code: 'INVALID_RESPONSE', message: 'La respuesta del gateway no tiene la forma esperada.' },
      status,
    );
  }
  return parsed.data;
}

export const apiGet = <T>(path: string, schema: ZodType<T>, signal?: AbortSignal): Promise<T> =>
  request(path, schema, { method: 'GET', signal });

export const apiPost = <T>(
  path: string,
  schema: ZodType<T>,
  body?: unknown,
  signal?: AbortSignal,
): Promise<T> => request(path, schema, { method: 'POST', body, signal });

export const apiPut = <T>(
  path: string,
  schema: ZodType<T>,
  body: unknown,
  signal?: AbortSignal,
): Promise<T> => request(path, schema, { method: 'PUT', body, signal });

/** El gateway borra con 204, así que no hay cuerpo que validar. */
export const apiDelete = async (path: string, signal?: AbortSignal): Promise<void> => {
  await send(path, { method: 'DELETE', signal });
};

export const api = {
  health: (signal?: AbortSignal): Promise<HealthResponse> =>
    apiGet('/health', healthResponseSchema, signal),
  tools: (signal?: AbortSignal): Promise<ToolsResponse> =>
    apiGet('/tools', toolsResponseSchema, signal),
  repos: (signal?: AbortSignal): Promise<RepoListResponse> =>
    apiGet('/repos', RepoListResponse, signal),
  repo: (id: number, signal?: AbortSignal): Promise<RepoDetailView> =>
    apiGet(`/repos/${id}`, RepoDetailView, signal),
  createRepo: (body: CreateRepoBody): Promise<Repo> => apiPost('/repos', Repo, body),
  githubStatus: (signal?: AbortSignal): Promise<GitHubStatus> =>
    apiGet('/github/status', GitHubStatus, signal),
  checkGitHub: (id: number): Promise<RepoCheckResult> =>
    apiPost(`/repos/${id}/github/check`, RepoCheckResult),
};
