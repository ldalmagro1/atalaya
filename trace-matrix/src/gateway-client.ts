import { JiraCredentialsResponse, Repo, apiErrorSchema } from '@atalaya/contracts';
import { AppError, INTERNAL_TOKEN_HEADER } from '@atalaya/core';

export type FetchFn = typeof fetch;

export interface RepoRef {
  owner: string;
  name: string;
}

/** Lo que la matriz le pide al gateway (los servicios se comunican por HTTP, ADR-001). */
export interface GatewayClient {
  /** Repo dado de alta con su configuración; lanza `REPO_NOT_REGISTERED` si no lo está. */
  getRepo(ref: RepoRef): Promise<Repo>;
  /** La conexión OAuth con Jira que guarda el gateway; `null` si no hay ninguna. */
  getJiraCredentials(): Promise<JiraCredentialsResponse | null>;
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

  async function get(path: string): Promise<{ status: number; body: unknown }> {
    try {
      const response = await fetchFn(`${baseUrl}${path}`, {
        headers: { [INTERNAL_TOKEN_HEADER]: internalToken },
        // El token no debe seguir a otro destino.
        redirect: 'error',
        signal: AbortSignal.timeout(timeoutMs),
      });
      return { status: response.status, body: (await response.json()) as unknown };
    } catch {
      throw unavailable();
    }
  }

  return {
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
