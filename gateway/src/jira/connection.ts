import { randomBytes } from 'node:crypto';
import type { JiraConnection, JiraCredentialsResponse, JiraSite } from '@atalaya/contracts';
import {
  AppError,
  JIRA_READ_SCOPES,
  JIRA_WRITE_SCOPES,
  jiraOAuthApiUrl,
  jiraReconnectError,
  type Db,
  type JiraFetch,
  type JiraOAuthAuth,
} from '@atalaya/core';

import {
  createJiraOAuthClient,
  GrantRejectedError,
  type AccessibleSite,
  type TokenGrant,
} from './oauth-client.js';
import { JiraConnectionStore, type StoredConnection } from './store.js';
import { createJiraTokenFile, type JiraTokens } from './token-file.js';

export const CALLBACK_PATH = '/api/jira/oauth/callback';
export const STATE_TTL_MS = 10 * 60 * 1000;
/** Autorizaciones a medio hacer que se recuerdan a la vez. */
const MAX_PENDING_STATES = 20;
/** Se renueva antes de que venza, para que un pedido largo no llegue con el token vencido. */
const EXPIRY_MARGIN_MS = 60_000;

export interface JiraOAuthSettings {
  readonly clientId: string;
  readonly clientSecret: string;
  /** Origen de la web (`WEB_BASE_URL`): de ahí salen el callback y la vuelta. */
  readonly webBaseUrl: string;
  /** Archivo cifrado de tokens. */
  readonly tokenPath: string;
}

export interface JiraConnectionOptions {
  db: Db;
  /** `null`: la app OAuth no está configurada. */
  oauth: JiraOAuthSettings | null;
  /** Hay token de API como alternativa. */
  apiTokenAvailable: boolean;
  /** Algún repositorio tiene la escritura habilitada. */
  wantsWrite: () => boolean;
  fetchFn?: JiraFetch;
  now?: () => number;
  /** Avisos sin valores sensibles. */
  warn?: (message: string) => void;
}

export interface JiraConnectionService {
  /** URL de autorización de Atlassian; `repoId` es adónde volver. */
  start(repoId: number | null): string;
  /** Adónde vuelve el navegador, sin código ni estado. */
  returnUrl(repoId: number | null, outcome: string): string;
  /** Consume el `state`: un segundo uso se rechaza. Devuelve el repo de origen. */
  consumeState(state: string): { repoId: number | null };
  connect(code: string): Promise<void>;
  selectSite(cloudId: string): void;
  disconnect(): void;
  status(): JiraConnection;
  /** Con qué sitio hablar por OAuth, o `null` si no hay una conexión que usar. */
  active(): { site: JiraSite; auth: JiraOAuthAuth } | null;
  /** Para otros servicios: un token de acceso vigente. */
  credentials(): Promise<JiraCredentialsResponse>;
}

const notConfigured = () =>
  new AppError(
    'JIRA_OAUTH_NOT_CONFIGURED',
    'Falta configurar la app OAuth de Jira: JIRA_OAUTH_CLIENT_ID y JIRA_OAUTH_CLIENT_SECRET.',
    503,
  );

/**
 * La conexión OAuth de la instalación (ATAL-96). Solo aquí se guardan y renuevan los tokens: el
 * de refresco cambia en cada uso, así que los pedidos simultáneos comparten una sola renovación.
 * Nada de esto puede impedir que arranque el gateway: un archivo ilegible pide reconectar.
 */
export function createJiraConnection(options: JiraConnectionOptions): JiraConnectionService {
  const { oauth, wantsWrite, now = () => Date.now(), warn = () => {} } = options;
  const store = new JiraConnectionStore(options.db);
  const client = oauth
    ? createJiraOAuthClient({
        clientId: oauth.clientId,
        clientSecret: oauth.clientSecret,
        redirectUri: `${oauth.webBaseUrl}${CALLBACK_PATH}`,
        fetchFn: options.fetchFn,
      })
    : null;
  const file = oauth ? createJiraTokenFile(oauth.tokenPath, oauth.clientSecret) : null;
  const states = new Map<string, { expires: number; repoId: number | null }>();
  /** Copia en memoria: si el archivo no se puede escribir, la conexión sigue hasta reiniciar. */
  let tokens: JiraTokens | null = file?.read() ?? null;
  let inflight: Promise<string> | null = null;
  /** Cambia al conectar o desconectar: una renovación anterior ya no escribe. */
  let generation = 0;

  function persist(next: JiraTokens): void {
    tokens = next;
    try {
      file?.write(next);
    } catch {
      warn('No se pudieron guardar los tokens de Jira: habrá que reconectar tras reiniciar.');
    }
  }

  /** La fila guardada; sin tokens que usar, pasa a `needs_reconnect`. */
  function current(): StoredConnection | null {
    const row = store.read();
    if (!row || row.status === 'needs_reconnect' || tokens) return row;
    const broken: StoredConnection = { ...row, status: 'needs_reconnect' };
    // Sin app configurada no se guarda: al volver las variables, los tokens siguen sirviendo.
    if (file) store.save(broken);
    return broken;
  }

  function markNeedsReconnect(): void {
    const row = store.read();
    if (row) store.save({ ...row, status: 'needs_reconnect' });
  }

  const expiry = (grant: TokenGrant) =>
    new Date(now() + grant.expiresInSeconds * 1000).toISOString();

  async function renew(): Promise<string> {
    const row = current();
    const used = tokens?.refreshToken;
    if (!client || !row || row.status === 'needs_reconnect' || !used) throw jiraReconnectError();
    const started = generation;
    let grant: TokenGrant;
    try {
      grant = await client.refresh(used);
    } catch (error) {
      if (!(error instanceof GrantRejectedError)) throw error;
      if (started === generation) markNeedsReconnect();
      throw jiraReconnectError();
    }
    // Se desconectó o reconectó mientras tanto: esta renovación no vale.
    if (started !== generation) throw jiraReconnectError();
    persist({ accessToken: grant.accessToken, refreshToken: grant.refreshToken });
    const latest = store.read() ?? row;
    store.save({
      ...latest,
      scopes: grant.scopes.length > 0 ? grant.scopes : latest.scopes,
      expiresAt: expiry(grant),
    });
    return grant.accessToken;
  }

  function renewOnce(): Promise<string> {
    inflight ??= renew().finally(() => {
      inflight = null;
    });
    return inflight;
  }

  async function accessToken(): Promise<string> {
    const row = current();
    if (!row || row.status !== 'connected' || !tokens) throw jiraReconnectError();
    if (Date.parse(row.expiresAt) - EXPIRY_MARGIN_MS > now()) return tokens.accessToken;
    return renewOnce();
  }

  const refresh = async (used: string): Promise<string> =>
    tokens && tokens.accessToken !== used ? tokens.accessToken : renewOnce();

  const publicSite = ({ cloudId, url, name }: AccessibleSite): JiraSite => ({ cloudId, url, name });

  const active: JiraConnectionService['active'] = () => {
    const row = current();
    // Con `needs_site` todavía no hay sitio: se sigue con el token de API si lo hay.
    if (!row?.site || row.status === 'needs_site') return null;
    const { site } = row;
    return {
      site,
      auth: {
        cloudId: site.cloudId,
        accessToken,
        refresh,
        scopes: () => store.read()?.scopes ?? [],
      },
    };
  };

  return {
    start(repoId) {
      if (!client || !file) throw notConfigured();
      try {
        file.probe();
      } catch {
        throw new AppError(
          'JIRA_OAUTH_STORAGE',
          'No se puede escribir en la carpeta de datos: la conexión no se podría guardar.',
          500,
        );
      }
      for (const [state, pending] of states) {
        if (pending.expires <= now()) states.delete(state);
      }
      while (states.size >= MAX_PENDING_STATES) {
        states.delete(states.keys().next().value as string);
      }
      const state = randomBytes(32).toString('base64url');
      states.set(state, { expires: now() + STATE_TTL_MS, repoId });
      const scopes = wantsWrite()
        ? [...JIRA_READ_SCOPES, ...JIRA_WRITE_SCOPES]
        : [...JIRA_READ_SCOPES];
      return client.authorizeUrl(state, scopes);
    },

    returnUrl(repoId, outcome) {
      const base = oauth?.webBaseUrl ?? '';
      const path = repoId === null ? '/' : `/repos/${repoId}/settings`;
      return `${base}${path}?jira=${encodeURIComponent(outcome)}`;
    },

    consumeState(state) {
      const pending = states.get(state);
      states.delete(state);
      if (!pending || pending.expires <= now()) {
        throw new AppError(
          'JIRA_OAUTH_STATE',
          'El pedido de autorización venció o ya se usó: empiece de nuevo.',
          400,
        );
      }
      return { repoId: pending.repoId };
    },

    async connect(code) {
      if (!client || !file) throw notConfigured();
      const grant = await client.exchange(code);
      const sites = await client.sites(grant.accessToken);
      const [first] = sites;
      if (!first) {
        throw new AppError(
          'JIRA_OAUTH_NO_SITE',
          'La cuenta autorizada no tiene acceso a ningún sitio de Jira.',
          400,
        );
      }
      generation += 1;
      persist({ accessToken: grant.accessToken, refreshToken: grant.refreshToken });
      const single = sites.length === 1;
      store.save({
        status: single ? 'connected' : 'needs_site',
        site: single ? publicSite(first) : null,
        scopes: grant.scopes.length > 0 ? grant.scopes : first.scopes,
        sites: single ? [] : sites,
        expiresAt: expiry(grant),
      });
    },

    selectSite(cloudId) {
      const row = current();
      const site = row?.status === 'needs_site' && row.sites.find((s) => s.cloudId === cloudId);
      if (!row || !site) {
        throw new AppError('JIRA_OAUTH_SITE', 'Ese sitio no está entre los autorizados.', 400);
      }
      store.save({ ...row, status: 'connected', site: publicSite(site), sites: [] });
    },

    disconnect() {
      generation += 1;
      tokens = null;
      store.delete();
      try {
        file?.delete();
      } catch {
        warn('No se pudo borrar el archivo de tokens de Jira.');
      }
    },

    status() {
      const row = current();
      const usesOAuth = Boolean(row?.site) && row?.status !== 'needs_site';
      return {
        mode: usesOAuth ? 'oauth' : options.apiTokenAvailable ? 'api_token' : 'none',
        status: row?.status ?? null,
        oauthAvailable: oauth !== null,
        site: row?.site ?? null,
        sites: row?.status === 'needs_site' ? row.sites.map(publicSite) : [],
        scopes: row?.scopes ?? [],
        expiresAt: row?.expiresAt ?? null,
        writeScopesMissing:
          row?.status === 'connected' &&
          wantsWrite() &&
          !JIRA_WRITE_SCOPES.every((scope) => row.scopes.includes(scope)),
      };
    },

    active,

    async credentials() {
      const live = active();
      if (!live) {
        throw new AppError('JIRA_NOT_CONNECTED', 'No hay una conexión OAuth con Jira.', 404);
      }
      const token = await accessToken();
      return {
        accessToken: token,
        apiBaseUrl: jiraOAuthApiUrl(live.site.cloudId),
        siteUrl: live.site.url,
        expiresAt: store.read()?.expiresAt ?? new Date(now()).toISOString(),
      };
    },
  };
}
