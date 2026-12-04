import { ApiRequestError } from '../../api/client';
import { describeApiError } from '../../api/errorMessages';

const MESSAGES: Record<string, string> = {
  REPO_NOT_REGISTERED: 'El repositorio no está dado de alta en Atalaya.',
  TOOL_DISABLED: 'El revisor de PR está deshabilitado en este repositorio.',
  GATEWAY_UNAVAILABLE: 'El revisor no pudo consultar la configuración en el gateway. Reintenta.',
  TOOL_UNAVAILABLE: 'El revisor de PR no responde. Comprueba que esté en marcha.',
  PR_UPDATED: 'El PR tiene commits nuevos desde esta revisión. Pide una revisión nueva a Claude.',
  PREVIEW_MISMATCH: 'Lo que se publicaría cambió desde esta vista previa. Vuelve a generarla.',
  REVIEW_NOT_FOUND: 'La revisión no existe.',
};

export const isCode = (error: unknown, code: string): boolean =>
  error instanceof ApiRequestError && error.code === code;

/** Mensaje en español para un error del revisor. */
export function describeError(error: unknown): string {
  if (!(error instanceof ApiRequestError)) return describeApiError(error);
  // El mensaje general de este código habla del alta de un repositorio.
  if (error.code === 'VALIDATION_ERROR') return error.message;
  return MESSAGES[error.code] ?? describeApiError(error);
}

/**
 * Al publicar, perder la respuesta no dice si el review quedó en GitHub: reintentar podría
 * duplicarlo.
 */
export function describePublishError(error: unknown): string {
  if (isCode(error, 'TOOL_UNAVAILABLE') || isCode(error, 'NETWORK_ERROR')) {
    return 'No se pudo confirmar la publicación. Mira el PR en GitHub antes de reintentar.';
  }
  return describeError(error);
}
