import { AppError } from '../lib/errors.js';

const MAX_JIRA_MESSAGE_CHARS = 300;

/**
 * El issue se creó en Jira, pero algo falló después (por ejemplo, no se pudo leer): quien llama
 * debe conocer la clave para no crear un duplicado al reintentar ni perder el rastro de lo creado.
 */
export class IssueCreatedError extends AppError {
  readonly createdKey: string;

  constructor(createdKey: string, message: string) {
    super('JIRA_UNAVAILABLE', message, 502);
    this.name = 'IssueCreatedError';
    this.createdKey = createdKey;
  }
}

/** Mensaje de un 400 de Jira, acotado: nunca se copia nada más de la respuesta. */
export async function jiraQueryMessage(response: Response): Promise<string> {
  try {
    const body = (await response.json()) as { errorMessages?: unknown; errors?: unknown };
    const messages = Array.isArray(body.errorMessages) ? body.errorMessages : [];
    const fields = body.errors && typeof body.errors === 'object' ? Object.values(body.errors) : [];
    const text = [...messages, ...fields].filter((m) => typeof m === 'string').join(' ');
    return text.slice(0, MAX_JIRA_MESSAGE_CHARS);
  } catch {
    return '';
  }
}

/** Operaciones que necesitan un tablero cuando el repositorio no tiene uno elegido. */
export function boardNotConfigured(): AppError {
  return new AppError(
    'JIRA_BOARD_NOT_CONFIGURED',
    'El repositorio no tiene un tablero de Jira configurado: elíjalo en su configuración.',
    400,
  );
}

/**
 * Errores de la lectura de issues: 401 `JIRA_AUTH`, 403 `JIRA_FORBIDDEN`, 404 de un issue
 * `JIRA_ISSUE_NOT_FOUND`, 400 `JIRA_QUERY_INVALID` con el mensaje de Jira; el resto como
 * `translateJiraStatus`. Los mensajes propios son fijos y nunca llevan la URL ni las credenciales.
 */
export function translateIssueStatus(
  status: number | null,
  projectKey: string,
  options: { issueKey?: string; jiraMessage?: string } = {},
): AppError {
  if (status === 403) {
    return new AppError(
      'JIRA_FORBIDDEN',
      'La cuenta de Jira no tiene permiso para ver estos issues.',
      403,
    );
  }
  if (status === 404 && options.issueKey) {
    return new AppError(
      'JIRA_ISSUE_NOT_FOUND',
      `El issue ${options.issueKey} no existe en Jira o la cuenta no tiene permiso para verlo.`,
      404,
    );
  }
  if (status === 400) {
    const detail = options.jiraMessage ? `: ${options.jiraMessage}` : '.';
    return new AppError('JIRA_QUERY_INVALID', `Jira rechazó la consulta${detail}`, 400);
  }
  return translateJiraStatus(status, projectKey);
}

/**
 * Errores de una escritura. Los mensajes propios son fijos: nunca llevan la URL ni las
 * credenciales. Un 400 lleva el mensaje de Jira, acotado. Si no se pudo confirmar la respuesta
 * (red, 5xx), la escritura pudo haberse aplicado: el mensaje pide mirar Jira antes de reintentar.
 */
export function translateWriteStatus(
  status: number | null,
  projectKey: string,
  options: { issueKey?: string; jiraMessage?: string } = {},
): AppError {
  if (status === 401) return translateJiraStatus(401, projectKey);
  if (status === 403) {
    return new AppError(
      'JIRA_WRITE_FORBIDDEN',
      'La cuenta de Jira no tiene permiso para hacer este cambio.',
      403,
    );
  }
  if (status === 404) {
    const target = options.issueKey ? `El issue ${options.issueKey}` : 'El recurso';
    return new AppError(
      'JIRA_ISSUE_NOT_FOUND',
      `${target} no existe en Jira o la cuenta no tiene permiso para verlo.`,
      404,
    );
  }
  if (status === 400) {
    const detail = options.jiraMessage ? `: ${options.jiraMessage}` : '.';
    return new AppError('JIRA_WRITE_INVALID', `Jira rechazó el cambio${detail}`, 400);
  }
  // Código propio: el motor lo registra como «sin confirmar», no como un rechazo claro.
  return new AppError(
    'JIRA_WRITE_UNCONFIRMED',
    'No se pudo confirmar el cambio en Jira. Revise el issue antes de reintentar.',
    502,
  );
}

/**
 * Traduce un estado HTTP de Jira a `AppError`. Los mensajes son fijos: nunca se copia el cuerpo
 * ni las cabeceras de la respuesta, para que las credenciales no puedan filtrarse. Jira responde
 * 404 cuando la cuenta no tiene permiso sobre un proyecto, y 403 también puede significarlo.
 */
export function translateJiraStatus(status: number | null, projectKey: string): AppError {
  if (status === 401) {
    return new AppError(
      'JIRA_AUTH',
      'Jira rechazó las credenciales: son inválidas o el token venció. Revise JIRA_EMAIL y JIRA_API_TOKEN en .env.',
      502,
    );
  }
  if (status === 403 || status === 404) {
    return new AppError(
      'JIRA_PROJECT_NOT_FOUND',
      `El proyecto ${projectKey} no existe en Jira o la cuenta no tiene permiso para verlo.`,
      404,
    );
  }
  return new AppError(
    'JIRA_UNAVAILABLE',
    'No se pudo conectar con Jira o respondió con un error. Reintente más tarde.',
    502,
  );
}
