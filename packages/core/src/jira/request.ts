import type { ZodType } from 'zod';
import { AppError } from '../lib/errors.js';
import { translateJiraStatus } from './errors.js';

export type JiraFetch = (url: string, init: RequestInit) => Promise<Response>;

export interface JiraRequestOptions {
  baseUrl: string;
  authorization: string;
  fetchFn: JiraFetch;
  timeoutMs: number;
}

export interface JiraRequest {
  /** `GET` de una ruta de la API; devuelve la respuesta tal cual, también si no es correcta. */
  send(path: string, projectKey: string): Promise<Response>;
  /** `GET` que exige una respuesta correcta con la forma de `schema`. */
  get<T>(path: string, projectKey: string, schema: ZodType<T>): Promise<T>;
  error(status: number | null, projectKey: string): AppError;
}

/** Las credenciales solo van en la cabecera de cada pedido; no se copian a errores ni mensajes. */
export function createJiraRequest(options: JiraRequestOptions): JiraRequest {
  const { baseUrl, authorization, fetchFn, timeoutMs } = options;

  async function send(path: string, projectKey: string): Promise<Response> {
    try {
      return await fetchFn(`${baseUrl}${path}`, {
        headers: { Authorization: authorization, Accept: 'application/json' },
        redirect: 'error',
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch {
      throw translateJiraStatus(null, projectKey);
    }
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
