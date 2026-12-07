import {
  createCachedTaskReader,
  createJiraProvider,
  type Db,
  type JiraFetch,
  type JiraProvider,
} from '@atalaya/core';
import type { BacklogJira } from '../backlog/engine.js';
import type { JiraCredentials, JiraLimits } from '../config.js';
import type { JiraConnectionService } from './connection.js';

export interface JiraRuntimeOptions {
  db: Db;
  connection: JiraConnectionService;
  /** Token de API (ATAL-17), la alternativa cuando no hay conexión OAuth. */
  apiToken: JiraCredentials | null;
  limits?: JiraLimits;
  fetchFn?: JiraFetch;
}

export interface LiveJira {
  provider: JiraProvider;
  backlog: BacklogJira;
}

/**
 * Elige en cada pedido con qué se habla con Jira, porque conectar y desconectar pasa con el
 * gateway andando: la conexión OAuth si la hay, si no el token de API. El proveedor se reutiliza
 * mientras no cambie, para no perder lo que la caché tiene en vuelo.
 */
export function createJiraRuntime(options: JiraRuntimeOptions): () => LiveJira | null {
  const { db, connection, apiToken, limits, fetchFn } = options;
  let built: { key: string; live: LiveJira } | null = null;

  function build(key: string, baseUrl: string, make: () => JiraProvider): LiveJira {
    if (built?.key === key) return built.live;
    const provider = make();
    const reader = createCachedTaskReader({
      provider,
      db,
      baseUrl,
      ...(limits?.cacheTtlSeconds ? { ttlSeconds: limits.cacheTtlSeconds } : {}),
    });
    built = { key, live: { provider, backlog: { tasks: provider, reader } } };
    return built.live;
  }

  const common = {
    ...(limits?.maxPages ? { maxPages: limits.maxPages } : {}),
    ...(fetchFn ? { fetchFn } : {}),
  };

  return () => {
    const oauth = connection.active();
    if (oauth) {
      const { site, auth } = oauth;
      return build(`oauth:${site.cloudId}`, site.url, () =>
        createJiraProvider({ ...common, baseUrl: site.url, oauth: auth }),
      );
    }
    if (!apiToken) return null;
    const { baseUrl, email } = apiToken;
    return build('api_token', baseUrl, () =>
      createJiraProvider({ ...common, baseUrl, email, apiToken: apiToken.apiToken }),
    );
  };
}
