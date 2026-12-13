import { Repo, apiErrorSchema } from '@atalaya/contracts';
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
  const { baseUrl, internalToken, fetchFn = fetch, timeoutMs = 10_000 } = options;

  return {
    async getRepo({ owner, name }) {
      let status: number;
      let body: unknown;
      try {
        const response = await fetchFn(
          `${baseUrl}/internal/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`,
          {
            headers: { [INTERNAL_TOKEN_HEADER]: internalToken },
            // El token no debe seguir a otro destino.
            redirect: 'error',
            signal: AbortSignal.timeout(timeoutMs),
          },
        );
        status = response.status;
        body = (await response.json()) as unknown;
      } catch {
        throw unavailable();
      }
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
  };
}
