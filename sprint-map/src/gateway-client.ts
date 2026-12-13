import {
  BacklogChangeCreated,
  JiraCredentialsResponse,
  Repo,
  apiErrorSchema,
  type ChangeSetInput,
} from '@atalaya/contracts';
import { AppError, INTERNAL_TOKEN_HEADER } from '@atalaya/core';

export type FetchFn = typeof fetch;

export interface RepoRef {
  owner: string;
  name: string;
}

/** Lo que el mapa le pide al gateway (los servicios se comunican por HTTP, ADR-001). */
export interface GatewayClient {
  /** Repo dado de alta con su configuración; lanza `REPO_NOT_REGISTERED` si no lo está. */
  getRepo(ref: RepoRef): Promise<Repo>;
  /** Token OAuth vigente de Jira, o `null` si no hay ninguna conexión OAuth. */
  getJiraCredentials(): Promise<JiraCredentialsResponse | null>;
  /** Registra un cambio pendiente; solo la web lo aplica (ATAL-49). */
  registerChange(change: ChangeSetInput): Promise<BacklogChangeCreated>;
}

export interface GatewayClientOptions {
  baseUrl: string;
  internalToken: string;
  /** Para inyectar un gateway falso en los tests. */
  fetchFn?: FetchFn;
  timeoutMs?: number;
}

const unavailable = () =>
  new AppError(
    'GATEWAY_UNAVAILABLE',
    'No se pudo consultar al gateway: compruebe que Atalaya esté corriendo completo.',
    502,
  );

export function createGatewayClient(options: GatewayClientOptions): GatewayClient {
  // Renovar el token de Jira puede tardar: el plazo cubre ese viaje.
  const { baseUrl, internalToken, fetchFn = fetch, timeoutMs = 20_000 } = options;

  async function request(path: string, body?: unknown): Promise<{ status: number; body: unknown }> {
    try {
      const response = await fetchFn(`${baseUrl}${path}`, {
        ...(body === undefined ? {} : { method: 'POST', body: JSON.stringify(body) }),
        headers: {
          [INTERNAL_TOKEN_HEADER]: internalToken,
          ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        },
        // El token no debe seguir a otro destino.
        redirect: 'error',
        signal: AbortSignal.timeout(timeoutMs),
      });
      return { status: response.status, body: (await response.json()) as unknown };
    } catch {
      throw unavailable();
    }
  }

  const get = (path: string) => request(path);

  return {
    async registerChange(change) {
      const { status, body } = await request('/internal/backlog-changes', change);
      if (status === 201) {
        const created = BacklogChangeCreated.safeParse(body);
        if (created.success) return created.data;
      }
      const error = apiErrorSchema.safeParse(body).data;
      // Lo que el gateway rechaza del cambio se muestra tal cual.
      if (error && status >= 400 && status < 500 && status !== 401) {
        throw new AppError(error.code, error.message, status);
      }
      throw unavailable();
    },

    async getRepo({ owner, name }) {
      const { status, body } = await get(
        `/internal/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`,
      );
      if (status === 200) {
        const repo = Repo.safeParse(body);
        if (repo.success) return repo.data;
      }
      // Un 404 sin ese código es otra cosa (p. ej. otro proceso en el puerto).
      if (status === 404 && apiErrorSchema.safeParse(body).data?.code === 'REPO_NOT_REGISTERED') {
        throw new AppError(
          'REPO_NOT_REGISTERED',
          `El repositorio ${owner}/${name} no está dado de alta en Atalaya.`,
          404,
        );
      }
      throw unavailable();
    },

    async getJiraCredentials() {
      const { status, body } = await get('/internal/jira/credentials');
      if (status === 200) {
        const credentials = JiraCredentialsResponse.safeParse(body);
        if (credentials.success) return credentials.data;
        throw unavailable();
      }
      const error = apiErrorSchema.safeParse(body).data;
      if (status === 404 && error?.code === 'JIRA_NOT_CONNECTED') return null;
      // Una conexión caída se informa tal cual; no se pasa en silencio al token de API.
      if (error?.code.startsWith('JIRA_')) throw new AppError(error.code, error.message, status);
      throw unavailable();
    },
  };
}
