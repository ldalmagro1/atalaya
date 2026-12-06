import { ApiRequestError } from './client';

/** Hora local de reinicio; suma la fecha si no es hoy. `null` si el valor no es una fecha. */
export function formatResetTime(resetAt: string, now = new Date()): string | null {
  const date = new Date(resetAt);
  if (Number.isNaN(date.getTime())) return null;
  const time = date.toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit' });
  if (date.toDateString() === now.toDateString()) return `a las ${time}`;
  const day = date.toLocaleDateString('es', { day: 'numeric', month: 'long' });
  return `el ${day} a las ${time}`;
}

const MESSAGES: Record<string, string> = {
  GITHUB_NOT_CONFIGURED: 'Falta configurar el token de GitHub en el `.env`.',
  GITHUB_AUTH:
    'GitHub rechazó el token: es inválido, venció o fue revocado. Revisa GITHUB_TOKEN en el `.env`.',
  REPO_NOT_FOUND_OR_NO_ACCESS:
    'El repositorio no existe en GitHub o el token no tiene acceso a él.',
  GITHUB_UNAVAILABLE:
    'No se pudo conectar con GitHub o respondió con un error. Reintenta más tarde.',
  REPO_EXISTS: 'Ese repositorio ya está agregado.',
  JIRA_NOT_CONFIGURED: 'Faltan las credenciales de Jira en el `.env`.',
  PREVIEW_MISMATCH:
    'Jira o el cambio ya no coinciden con lo que se mostró. Actualiza la vista previa y revísala de nuevo.',
  CONFLICT: 'Algo cambió en Jira después de proponer el cambio. Revisa los campos marcados.',
  CHANGE_NOT_PENDING: 'Este cambio ya no está pendiente: no se puede aplicar de nuevo.',
  APPLY_IN_PROGRESS: 'Este cambio ya se está aplicando o deshaciendo. Espera a que termine.',
  VALIDATION_ERROR:
    'Escribe el repositorio como owner/nombre, con letras, números, guiones, puntos o guiones bajos.',
};

/** Mensaje en español para un error de la API; los códigos desconocidos conservan el suyo. */
export function describeApiError(error: unknown): string {
  if (!(error instanceof ApiRequestError)) return 'Ocurrió un error inesperado.';
  if (error.code === 'GITHUB_RATE_LIMIT') {
    const reset = error.resetAt ? formatResetTime(error.resetAt) : null;
    return reset
      ? `GitHub alcanzó el límite de uso. Se reinicia ${reset}.`
      : 'GitHub alcanzó el límite de uso. Reintenta más tarde.';
  }
  return MESSAGES[error.code] ?? error.message;
}
