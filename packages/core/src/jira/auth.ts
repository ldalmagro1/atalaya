import { AppError } from '../lib/errors.js';

/** Permisos que se piden siempre (ATAL-96): leer issues, tableros, sprints e historial. */
export const JIRA_READ_SCOPES = [
  'offline_access',
  'read:jira-work',
  'read:board-scope:jira-software',
  'read:sprint:jira-software',
  'read:project:jira',
] as const;

/** Se suman solo si algún repositorio tiene la escritura habilitada. */
export const JIRA_WRITE_SCOPES = [
  'write:jira-work',
  'write:sprint:jira-software',
  'write:board-scope:jira-software',
  // Listar a quién asignar (ATAL-78): solo hace falta para editar.
  'read:jira-user',
] as const;

/** Credenciales OAuth de un sitio. Quien la implementa guarda y refresca los tokens. */
export interface JiraOAuthAuth {
  cloudId: string;
  /** Token de acceso vigente. */
  accessToken(): Promise<string>;
  /** Token nuevo tras un 401 con `used`; si otro pedido ya lo renovó, devuelve ese. */
  refresh(used: string): Promise<string>;
  /** Permisos concedidos. */
  scopes(): readonly string[];
}

/**
 * Fallo de autorización con OAuth. El pedido no llegó a aplicarse, así que una escritura lo deja
 * pasar tal cual en lugar de marcarla «sin confirmar».
 */
export class JiraAuthError extends AppError {}

export const jiraReconnectError = (): JiraAuthError =>
  new JiraAuthError(
    'JIRA_AUTH',
    'Jira rechazó la conexión: vuelva a conectar la cuenta desde la configuración del repositorio.',
    502,
  );

export const jiraScopeError = (scopes: readonly string[]): JiraAuthError =>
  new JiraAuthError(
    'JIRA_SCOPE_MISSING',
    `La conexión con Jira no tiene el permiso ${scopes.join(', ')}: vuelva a conectar la cuenta.`,
    403,
  );

/** Permisos que exige una ruta de la API (la ruta empieza con `/rest/`). */
export function requiredScopes(method: string, path: string): string[] {
  const read = method === 'GET' || path.startsWith('/rest/api/3/search/');
  if (path.startsWith('/rest/agile/1.0/sprint/')) {
    return [read ? 'read:sprint:jira-software' : 'write:sprint:jira-software'];
  }
  if (path.startsWith('/rest/agile/1.0/backlog/')) return ['write:board-scope:jira-software'];
  if (path.startsWith('/rest/agile/1.0/board')) {
    return /^\/rest\/agile\/1\.0\/board\/[^/?]+\/sprint/.test(path)
      ? ['read:sprint:jira-software']
      : ['read:board-scope:jira-software', 'read:project:jira'];
  }
  if (path.startsWith('/rest/api/3/user/')) return ['read:jira-user'];
  return [read ? 'read:jira-work' : 'write:jira-work'];
}
