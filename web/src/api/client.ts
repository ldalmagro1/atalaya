import {
  BacklogChange,
  BacklogChangeListResponse,
  ChangePreview,
  GitHubStatus,
  InvalidSettingsResponse,
  JiraCheckResult,
  JiraConnection,
  JiraOptionsResponse,
  Repo,
  RepoCheckResult,
  RepoDetailView,
  RepoListResponse,
  RepoBranches,
  RepoReadme,
  SESSION_ERROR_CODES,
  accessAlertsResponseSchema,
  apiErrorSchema,
  claudeManifestSchema,
  claudeStatusSchema,
  healthResponseSchema,
  toolsResponseSchema,
  instanceInfoSchema,
  versionStatusSchema,
  type AccessAlertsResponse,
  type ApiError,
  type ClaudeManifest,
  type ClaudeStatus,
  type CreateRepoBody,
  type HealthResponse,
  type InstanceInfo,
  type RepoConfig,
  type SettingsError,
  type ToolsResponse,
  type VersionStatus,
} from '@atalaya/contracts';
import type { ZodType } from 'zod';

/** Error de API con la forma `{ code, message }` y el estado HTTP (0 si no hubo respuesta). */
export class ApiRequestError extends Error {
  readonly code: string;
  readonly status: number;
  /** Solo en límites de uso: cuándo se reinicia, en ISO 8601. */
  readonly resetAt?: string;
  /** Solo en `INVALID_SETTINGS`: qué campos rechazó el servicio de la herramienta. */
  readonly settingsErrors?: SettingsError[];
  /** Solo en `CONFLICT` al aplicar un cambio al backlog: qué cambió en Jira. */
  readonly conflicts?: ApiError['conflicts'];

  constructor(error: ApiError, status: number, settingsErrors?: SettingsError[]) {
    super(error.message);
    this.name = 'ApiRequestError';
    this.code = error.code;
    this.status = status;
    this.resetAt = error.resetAt;
    this.settingsErrors = settingsErrors;
    this.conflicts = error.conflicts;
  }
}

const sessionListeners = new Set<() => void>();

/** Avisa cuando un pedido descubre que la sesión de Access venció. Devuelve cómo darse de baja. */
export function onSessionExpired(listener: () => void): () => void {
  sessionListeners.add(listener);
  return () => {
    sessionListeners.delete(listener);
  };
}

function sessionExpired(status: number): ApiRequestError {
  sessionListeners.forEach((listener) => listener());
  return new ApiRequestError(
    {
      code: 'SESSION_EXPIRED',
      message: 'Tu sesión venció. Recarga la página para volver a iniciar sesión.',
    },
    status,
  );
}

const isJson = (response: Response): boolean =>
  /^application\/([\w.+-]+\+)?json\b/i.test(response.headers.get('content-type') ?? '');

/**
 * Señales de sesión vencida: Access redirige al login o responde algo que no es JSON, y el gateway
 * responde 401 con un código de sesión. Un 5xx sin JSON es una caída, no una sesión vencida.
 */
function isSessionExpired(response: Response, payload: unknown): boolean {
  // Con `redirect: 'manual'` el navegador oculta la redirección: tipo `opaqueredirect` y estado 0.
  if (response.type === 'opaqueredirect' || response.redirected) return true;
  if (response.status >= 300 && response.status < 400) return true;
  if (response.status === 401) {
    const error = apiErrorSchema.safeParse(payload);
    if (!error.success) return true;
    return (SESSION_ERROR_CODES as readonly string[]).includes(error.data.code);
  }
  // El 204 no trae cuerpo, así que tampoco `content-type`.
  if (response.status === 204) return false;
  return (response.ok || response.status === 403) && !isJson(response);
}

/** Toda la web habla solo con el gateway, por rutas relativas `/api/...` (proxy de Vite en dev). */
const API_BASE = '/api';

interface RequestOptions {
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  signal?: AbortSignal;
}

/** Hace el pedido y devuelve el cuerpo de una respuesta correcta (`undefined` si no es JSON). */
async function send(path: string, { method, body, signal }: RequestOptions) {
  // Sin body no se declara `content-type`: Fastify rechaza un JSON vacío.
  // Con `x-requested-with`, Access puede responder 401 en lugar de redirigir.
  const headers: Record<string, string> = {
    accept: 'application/json',
    'x-requested-with': 'XMLHttpRequest',
  };
  if (body !== undefined) headers['content-type'] = 'application/json';

  let response: Response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal,
      // Seguir la redirección al login (otro origen) fallaría como un error de red.
      redirect: 'manual',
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

  if (isSessionExpired(response, payload)) throw sessionExpired(response.status);

  if (!response.ok) {
    const parsedError = apiErrorSchema.safeParse(payload);
    const invalid = InvalidSettingsResponse.safeParse(payload);
    throw new ApiRequestError(
      parsedError.success
        ? parsedError.data
        : { code: 'HTTP_ERROR', message: `El gateway respondió ${response.status}.` },
      response.status,
      invalid.success ? invalid.data.errors : undefined,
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

export const apiPatch = <T>(
  path: string,
  schema: ZodType<T>,
  body: unknown,
  signal?: AbortSignal,
): Promise<T> => request(path, schema, { method: 'PATCH', body, signal });

/** El gateway borra con 204, así que no hay cuerpo que validar. */
export const apiDelete = async (path: string, signal?: AbortSignal): Promise<void> => {
  await send(path, { method: 'DELETE', signal });
};

export const api = {
  accessAlerts: (signal?: AbortSignal): Promise<AccessAlertsResponse> =>
    apiGet('/access/alerts', accessAlertsResponseSchema, signal),
  dismissAccessAlert: (id: number): Promise<AccessAlertsResponse> =>
    apiPost(`/access/alerts/${id}/dismiss`, accessAlertsResponseSchema),
  health: (signal?: AbortSignal): Promise<HealthResponse> =>
    apiGet('/health', healthResponseSchema, signal),
  tools: (signal?: AbortSignal): Promise<ToolsResponse> =>
    apiGet('/tools', toolsResponseSchema, signal),
  claudeStatus: (signal?: AbortSignal): Promise<ClaudeStatus> =>
    apiGet('/claude/status', claudeStatusSchema, signal),
  claudeManifest: (signal?: AbortSignal): Promise<ClaudeManifest> =>
    apiGet('/claude/manifest', claudeManifestSchema, signal),
  instanceInfo: (signal?: AbortSignal): Promise<InstanceInfo> =>
    apiGet('/system/instance', instanceInfoSchema, signal),
  versionStatus: (signal?: AbortSignal): Promise<VersionStatus> =>
    apiGet('/system/version', versionStatusSchema, signal),
  repos: (signal?: AbortSignal): Promise<RepoListResponse> =>
    apiGet('/repos', RepoListResponse, signal),
  repo: (id: number, signal?: AbortSignal): Promise<RepoDetailView> =>
    apiGet(`/repos/${id}`, RepoDetailView, signal),
  repoBranches: (id: number, signal?: AbortSignal): Promise<RepoBranches> =>
    apiGet(`/repos/${id}/branches`, RepoBranches, signal),
  repoReadme: (id: number, signal?: AbortSignal): Promise<RepoReadme> =>
    apiGet(`/repos/${id}/readme`, RepoReadme, signal),
  createRepo: (body: CreateRepoBody): Promise<Repo> => apiPost('/repos', Repo, body),
  backlogChanges: (repoId: number, signal?: AbortSignal): Promise<BacklogChangeListResponse> =>
    apiGet(`/backlog-changes?repo=${repoId}`, BacklogChangeListResponse, signal),
  backlogPreview: (id: number, signal?: AbortSignal): Promise<ChangePreview> =>
    apiGet(`/backlog-changes/${id}/preview`, ChangePreview, signal),
  applyBacklogChange: (id: number, previewHash: string): Promise<BacklogChange> =>
    apiPost(`/backlog-changes/${id}/apply`, BacklogChange, { previewHash }),
  discardBacklogChange: (id: number): Promise<BacklogChange> =>
    apiPost(`/backlog-changes/${id}/discard`, BacklogChange),
  undoBacklogChange: (id: number): Promise<BacklogChange> =>
    apiPost(`/backlog-changes/${id}/undo`, BacklogChange),
  githubStatus: (signal?: AbortSignal): Promise<GitHubStatus> =>
    apiGet('/github/status', GitHubStatus, signal),
  checkGitHub: (id: number): Promise<RepoCheckResult> =>
    apiPost(`/repos/${id}/github/check`, RepoCheckResult),
  checkJira: (id: number, projectKey: string): Promise<JiraCheckResult> =>
    apiPost(`/repos/${id}/jira/check`, JiraCheckResult, { projectKey }),
  jiraOptions: (id: number, signal?: AbortSignal): Promise<JiraOptionsResponse> =>
    apiGet(`/repos/${id}/jira/options`, JiraOptionsResponse, signal),
  jiraConnection: (signal?: AbortSignal): Promise<JiraConnection> =>
    apiGet('/jira/connection', JiraConnection, signal),
  selectJiraSite: (cloudId: string): Promise<JiraConnection> =>
    apiPost('/jira/connection/site', JiraConnection, { cloudId }),
  disconnectJira: (): Promise<JiraConnection> =>
    request('/jira/connection', JiraConnection, { method: 'DELETE' }),
  saveRepoConfig: (id: number, config: RepoConfig): Promise<Repo> =>
    apiPut(`/repos/${id}/config`, Repo, config),
  saveRepoTool: (
    id: number,
    toolId: string,
    body: { enabled: boolean; settings: unknown },
  ): Promise<Repo> => apiPut(`/repos/${id}/tools/${toolId}`, Repo, body),
  deleteRepo: (id: number): Promise<void> => apiDelete(`/repos/${id}`),
};
