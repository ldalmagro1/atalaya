import type { FastifyError, FastifyInstance } from 'fastify';
import { ZodError } from 'zod';

/** Datos opcionales de un error que también viajan en la respuesta. */
export interface ErrorDetails {
  /** Cuándo se reinicia un límite de uso, en ISO 8601. */
  resetAt?: string;
  /** Tamaño de un texto que supera el límite de GitHub al publicar, y el límite. */
  chars?: number;
  max?: number;
  /** Solo en `CONFLICT` (ATAL-49): qué campos de qué issue cambiaron en Jira desde la propuesta. */
  conflicts?: { opIndex: number; key: string; fields: string[] }[];
}

/** Error de aplicación con código estable, mensaje y estado HTTP. */
export class AppError extends Error {
  readonly code: string;
  readonly status: number;
  readonly resetAt?: string;
  readonly chars?: number;
  readonly max?: number;
  readonly conflicts?: ErrorDetails['conflicts'];

  constructor(code: string, message: string, status: number, details: ErrorDetails = {}) {
    super(message);
    this.name = 'AppError';
    this.code = code;
    this.status = status;
    this.resetAt = details.resetAt;
    this.chars = details.chars;
    this.max = details.max;
    this.conflicts = details.conflicts;
  }
}

export interface ErrorBody extends ErrorDetails {
  code: string;
  message: string;
}

/**
 * Registra el manejador uniforme de errores: toda respuesta de error tiene forma
 * `{ code, message }`, más `resetAt`, `chars` y `max` si el error los trae. Los errores no previstos no filtran
 * detalles internos.
 */
export function registerErrorHandling(app: FastifyInstance): void {
  app.setNotFoundHandler((_request, reply) => {
    const body: ErrorBody = { code: 'NOT_FOUND', message: 'Ruta inexistente.' };
    return reply.code(404).send(body);
  });

  app.setErrorHandler((error: FastifyError | AppError | ZodError, request, reply) => {
    if (error instanceof AppError) {
      const body: ErrorBody = { code: error.code, message: error.message };
      if (error.resetAt) body.resetAt = error.resetAt;
      if (error.chars !== undefined) body.chars = error.chars;
      if (error.max !== undefined) body.max = error.max;
      if (error.conflicts) body.conflicts = error.conflicts;
      return reply.code(error.status).send(body);
    }
    if (error instanceof ZodError) {
      const body: ErrorBody = {
        code: 'VALIDATION_ERROR',
        message: error.issues
          .map((issue) => `${issue.path.join('.') || '(raíz)'}: ${issue.message}`)
          .join('; '),
      };
      return reply.code(400).send(body);
    }
    const status = 'statusCode' in error ? error.statusCode : undefined;
    if (status !== undefined && status >= 400 && status < 500) {
      const body: ErrorBody = { code: 'BAD_REQUEST', message: error.message };
      return reply.code(status).send(body);
    }
    request.log.error({ err: error }, 'Error no controlado');
    const body: ErrorBody = { code: 'INTERNAL_ERROR', message: 'Error interno.' };
    return reply.code(500).send(body);
  });
}
