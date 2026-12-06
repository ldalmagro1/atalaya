import type { ZodType } from 'zod';
import { AppError } from '../lib/errors.js';
import { translateJiraStatus } from './errors.js';

export type JiraFetch = (url: string, init: RequestInit) => Promise<Response>;

export interface JiraRequestOptions {
  baseUrl: string;
  authorization: string;
  fetchFn: JiraFetch;
  timeoutMs: number;
  /** Espera entre reintentos; se inyecta en los tests para no esperar de verdad. */
  sleep?: (ms: number) => Promise<void>;
}

/** Reintentos de un 429 y espera máxima por intento. */
export const MAX_RATE_LIMIT_RETRIES = 3;
const MAX_WAIT_MS = 60_000;
const BASE_WAIT_MS = 1_000;

export interface SendOptions {
  /** Reintenta los 429 respetando `Retry-After` (hasta 3 veces). */
  retry?: boolean;
  /** Si se da, el pedido lleva este cuerpo JSON y, sin `method`, es un `POST`. */
  body?: unknown;
  /** Por defecto `GET`, o `POST` con cuerpo. Solo la escritura usa `PUT` y `DELETE`. */
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE';
}

export interface JiraRequest {
  /** Pedido a una ruta de la API; devuelve la respuesta tal cual, también si no es correcta. */
  send(path: string, projectKey: string, options?: SendOptions): Promise<Response>;
  /** `GET` que exige una respuesta correcta con la forma de `schema`. */
  get<T>(path: string, projectKey: string, schema: ZodType<T>): Promise<T>;
  error(status: number | null, projectKey: string): AppError;
}

/** Segundos o fecha HTTP de `Retry-After`, en milisegundos; `null` si no sirve. */
export function retryAfterMs(header: string | null, now = Date.now()): number | null {
  if (header === null) return null;
  const value = header.trim();
  if (/^\d+$/.test(value)) return Math.min(Number(value) * 1000, MAX_WAIT_MS);
  const date = Date.parse(value);
  return Number.isNaN(date) ? null : Math.min(Math.max(date - now, 0), MAX_WAIT_MS);
}

/** Las credenciales solo van en la cabecera de cada pedido; no se copian a errores ni mensajes. */
export function createJiraRequest(options: JiraRequestOptions): JiraRequest {
  const { baseUrl, authorization, fetchFn, timeoutMs } = options;
  const sleep =
    options.sleep ?? ((ms: number) => new Promise<void>((done) => setTimeout(done, ms)));

  async function once(path: string, projectKey: string, send: SendOptions): Promise<Response> {
    const hasBody = send.body !== undefined;
    try {
      return await fetchFn(`${baseUrl}${path}`, {
        method: send.method ?? (hasBody ? 'POST' : 'GET'),
        headers: {
          Authorization: authorization,
          Accept: 'application/json',
          ...(hasBody ? { 'Content-Type': 'application/json' } : {}),
        },
        ...(hasBody ? { body: JSON.stringify(send.body) } : {}),
        redirect: 'error',
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch {
      throw translateJiraStatus(null, projectKey);
    }
  }

  async function send(
    path: string,
    projectKey: string,
    sendOptions: SendOptions = {},
  ): Promise<Response> {
    let response = await once(path, projectKey, sendOptions);
    for (let retry = 0; sendOptions.retry && response.status === 429; retry += 1) {
      if (retry >= MAX_RATE_LIMIT_RETRIES) break;
      const wait = retryAfterMs(response.headers.get('retry-after')) ?? BASE_WAIT_MS * 2 ** retry;
      await sleep(wait);
      response = await once(path, projectKey, sendOptions);
    }
    return response;
  }

  return {
    send,
    error: translateJiraStatus,
    async get<T>(path: string, projectKey: string, schema: ZodType<T>): Promise<T> {
      const res = await send(path, projectKey);
      if (!res.ok) throw translateJiraStatus(res.status, projectKey);
      let body: unknown;
      try {
        body = await res.json();
      } catch {
        throw translateJiraStatus(null, projectKey);
      }
      const parsed = schema.safeParse(body);
      if (!parsed.success) {
        throw new AppError('JIRA_UNAVAILABLE', 'Jira respondió con un formato inesperado.', 502);
      }
      return parsed.data;
    },
  };
}
