import type { FastifyInstance } from 'fastify';
import { AppError } from '@atalaya/core';

/**
 * Un cambio exige el `Origin` de la web: otro sitio, o un cliente sin él, no puede dispararlo con
 * la sesión del navegador (ADR-004). Las lecturas pasan.
 */
export function requireWebOrigin(app: FastifyInstance, allowedOrigins: readonly string[]): void {
  app.addHook('onRequest', async (request) => {
    if (request.method === 'GET' || request.method === 'HEAD' || request.method === 'OPTIONS')
      return;
    const { origin, host } = request.headers;
    const sameOrigin = host !== undefined && origin === `http://${host}`;
    if (origin === undefined || !(allowedOrigins.includes(origin) || sameOrigin)) {
      throw new AppError('ORIGIN_NOT_ALLOWED', 'Origen no permitido.', 403);
    }
  });
}
