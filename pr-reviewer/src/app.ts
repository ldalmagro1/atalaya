import type { FastifyInstance } from 'fastify';
import { createServiceApp, type CreateServiceAppOptions } from '@atalaya/core';

/** Arma el servicio del revisor. El `id` es el del registro del gateway. */
export function buildApp(
  options: Pick<CreateServiceAppOptions, 'internalToken' | 'logger'>,
): FastifyInstance {
  return createServiceApp({
    id: 'pr_reviewer',
    name: 'Revisor de PR',
    description: 'Lee pull requests de GitHub y ayuda a revisarlos con Claude.',
    version: '0.0.0',
    ...options,
  });
}
