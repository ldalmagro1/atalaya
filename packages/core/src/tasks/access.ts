import type { JiraCredentialsResponse } from '@atalaya/contracts';
import type { Db } from '../db/open.js';
import { AppError } from '../lib/errors.js';
import { createDelegatedTaskProvider, createTaskProvider, type TaskFetch } from './provider.js';
import type { TaskProvider } from './types.js';
import { createCachedTaskReader, type CachedTaskReader } from '../jira/cached-reader.js';

/** Las credenciales del token de API, o `null` si el servicio no las tiene. */
export type TaskApiToken = { baseUrl: string; email: string; apiToken: string } | null;

/** De dónde sale la conexión OAuth: el gateway, que la guarda y la renueva. */
export interface TaskCredentialsSource {
  /** `null` si no hay ninguna conexión. */
  getJiraCredentials(): Promise<JiraCredentialsResponse | null>;
}

export interface TaskAccessOptions {
  db: Db;
  gateway: TaskCredentialsSource;
  apiToken: TaskApiToken;
  maxPages?: number;
  cacheTtlSeconds?: number;
  /** Para inyectar un Jira falso en los tests. */
  fetchFn?: TaskFetch;
  now?: () => Date;
}

/** Hace una lectura de Jira con la credencial vigente y explica sus fallos. */
export type WithTaskReader = <T>(work: (reader: CachedTaskReader) => Promise<T>) => Promise<T>;

const notConfigured = () =>
  new AppError(
    'JIRA_NOT_CONFIGURED',
    'Jira no está conectado: conéctelo por OAuth desde la configuración del repositorio, o defina JIRA_BASE_URL, JIRA_EMAIL y JIRA_API_TOKEN en .env y reinicie Atalaya.',
    503,
  );

const TOKEN_HINT =
  'Conecte Jira por OAuth desde la configuración del repositorio, o genere otro token y actualice JIRA_API_TOKEN.';

/**
 * Con un token vencido o revocado, Jira no siempre responde 401: puede tratar el pedido como
 * anónimo y decir que el proyecto, el tablero o la consulta no existen. Se avisa de las dos cosas.
 */
const MAY_BE_THE_TOKEN = new Set([
  'JIRA_PROJECT_NOT_FOUND',
  'JIRA_BOARD_NOT_FOUND',
  'JIRA_QUERY_INVALID',
  'JIRA_FORBIDDEN',
]);

export function explainApiTokenError(error: unknown): unknown {
  if (!(error instanceof AppError)) return error;
  if (error.code === 'JIRA_AUTH') {
    return new AppError(
      'JIRA_AUTH',
      `Jira rechazó el token de API: es inválido, venció o se revocó. ${TOKEN_HINT}`,
      error.status,
    );
  }
  if (!MAY_BE_THE_TOKEN.has(error.code)) return error;
  return new AppError(
    error.code,
    `${error.message} Si antes funcionaba, puede que el token de API ya no sirva. ${TOKEN_HINT}`,
    error.status,
  );
}

/**
 * Elige en cada pedido cómo hablar con Jira, porque conectar y desconectar pasa con el servicio
 * andando: la conexión OAuth que guarda el gateway y, solo si no hay ninguna, el token de API.
 */
export function createTaskAccess(options: TaskAccessOptions): WithTaskReader {
  const { db, gateway, apiToken, maxPages, cacheTtlSeconds, fetchFn, now } = options;
  let built: { key: string; reader: CachedTaskReader } | null = null;

  const common = {
    ...(maxPages ? { maxPages } : {}),
    ...(fetchFn ? { fetchFn } : {}),
  };

  function build(key: string, baseUrl: string, make: () => TaskProvider): CachedTaskReader {
    if (built?.key === key) return built.reader;
    const reader = createCachedTaskReader({
      provider: make(),
      db,
      baseUrl,
      ...(cacheTtlSeconds ? { ttlSeconds: cacheTtlSeconds } : {}),
      ...(now ? { now } : {}),
    });
    built = { key, reader };
    return reader;
  }

  /** Los tokens los guarda y renueva el gateway: aquí solo se piden. */
  async function accessToken(): Promise<string> {
    const credentials = await gateway.getJiraCredentials();
    if (credentials) return credentials.accessToken;
    throw new AppError('JIRA_AUTH', 'Se desconectó Jira mientras se leía: reintente.', 502);
  }

  function fromOAuth({ siteUrl, apiBaseUrl }: JiraCredentialsResponse): CachedTaskReader {
    return build(`oauth:${apiBaseUrl}`, siteUrl, () =>
      createDelegatedTaskProvider({ ...common, siteUrl, apiUrl: apiBaseUrl, accessToken }),
    );
  }

  return async (work) => {
    let credentials: JiraCredentialsResponse | null;
    try {
      credentials = await gateway.getJiraCredentials();
    } catch (error) {
      // Atlassian no deja renovar ahora: la conexión ya conocida puede servir lo guardado.
      const down = error instanceof AppError && error.code === 'JIRA_UNAVAILABLE';
      if (down && built?.key.startsWith('oauth:')) return work(built.reader);
      throw error;
    }
    if (credentials) return work(fromOAuth(credentials));
    if (!apiToken) throw notConfigured();
    try {
      const reader = build('api_token', apiToken.baseUrl, () =>
        createTaskProvider({ ...common, ...apiToken }),
      );
      return await work(reader);
    } catch (error) {
      throw explainApiTokenError(error);
    }
  };
}
