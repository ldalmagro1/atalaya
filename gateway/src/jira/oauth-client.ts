import { z } from 'zod';
import type { JiraSite } from '@atalaya/contracts';
import { AppError, type JiraFetch } from '@atalaya/core';

export const AUTHORIZE_URL = 'https://auth.atlassian.com/authorize';
export const TOKEN_URL = 'https://auth.atlassian.com/oauth/token';
export const RESOURCES_URL = 'https://api.atlassian.com/oauth/token/accessible-resources';

const TIMEOUT_MS = 10_000;

const tokenSchema = z.looseObject({
  access_token: z.string().min(1),
  refresh_token: z.string().min(1).optional(),
  expires_in: z.number().positive(),
  scope: z.string().optional(),
});

const resourcesSchema = z.array(
  z.looseObject({
    id: z.string(),
    url: z.string(),
    name: z.string(),
    scopes: z.array(z.string()),
  }),
);

export interface TokenGrant {
  accessToken: string;
  refreshToken: string;
  expiresInSeconds: number;
  /** Permisos concedidos; vacío si la respuesta no los trae. */
  scopes: string[];
}

export type AccessibleSite = JiraSite & { scopes: string[] };

/** Atlassian rechazó el código o el token de refresco: no sirve reintentar. */
export class GrantRejectedError extends AppError {
  constructor() {
    super('JIRA_OAUTH_REJECTED', 'Atlassian rechazó la autorización: vuelva a conectar.', 502);
  }
}

const unavailable = () =>
  new AppError(
    'JIRA_UNAVAILABLE',
    'No se pudo conectar con Atlassian o respondió con un error. Reintente más tarde.',
    502,
  );

export interface JiraOAuthClient {
  authorizeUrl(state: string, scopes: readonly string[]): string;
  exchange(code: string): Promise<TokenGrant>;
  refresh(refreshToken: string): Promise<TokenGrant>;
  sites(accessToken: string): Promise<AccessibleSite[]>;
}

export interface JiraOAuthClientOptions {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  fetchFn?: JiraFetch;
}

/** Los mensajes de error son fijos: nunca copian cuerpos, códigos ni tokens. */
export function createJiraOAuthClient(options: JiraOAuthClientOptions): JiraOAuthClient {
  const { clientId, clientSecret, redirectUri, fetchFn = fetch } = options;

  async function call(url: string, init: RequestInit): Promise<Response> {
    try {
      return await fetchFn(url, {
        ...init,
        redirect: 'error',
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch {
      throw unavailable();
    }
  }

  async function token(grant: Record<string, string>): Promise<TokenGrant> {
    const res = await call(TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ ...grant, client_id: clientId, client_secret: clientSecret }),
    });
    if ([400, 401, 403].includes(res.status)) throw new GrantRejectedError();
    if (!res.ok) throw unavailable();
    const parsed = tokenSchema.safeParse(await res.json().catch(() => null));
    if (!parsed.success || !parsed.data.refresh_token) throw unavailable();
    return {
      accessToken: parsed.data.access_token,
      refreshToken: parsed.data.refresh_token,
      expiresInSeconds: parsed.data.expires_in,
      scopes: parsed.data.scope?.split(' ').filter(Boolean) ?? [],
    };
  }

  return {
    authorizeUrl(state, scopes) {
      const query = new URLSearchParams({
        audience: 'api.atlassian.com',
        client_id: clientId,
        scope: scopes.join(' '),
        redirect_uri: redirectUri,
        state,
        response_type: 'code',
        prompt: 'consent',
      });
      return `${AUTHORIZE_URL}?${query}`;
    },
    exchange: (code) =>
      token({ grant_type: 'authorization_code', code, redirect_uri: redirectUri }),
    refresh: (refreshToken) => token({ grant_type: 'refresh_token', refresh_token: refreshToken }),
    async sites(accessToken) {
      const res = await call(RESOURCES_URL, {
        headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/json' },
      });
      if (!res.ok) throw unavailable();
      const parsed = resourcesSchema.safeParse(await res.json().catch(() => null));
      if (!parsed.success) throw unavailable();
      // Solo sitios de Jira Cloud: la URL se usa para armar enlaces y la caché.
      return parsed.data
        .filter(
          (site) =>
            /^[A-Za-z0-9-]{1,100}$/.test(site.id) &&
            /^https:\/\/[a-z0-9-]+\.atlassian\.net$/.test(site.url) &&
            site.scopes.some((scope) => scope.includes('jira')),
        )
        .map(({ id, url, name, scopes }) => ({ cloudId: id, url, name, scopes }));
    },
  };
}
