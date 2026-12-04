import type { FastifyInstance } from 'fastify';
import { createServiceApp, type CreateServiceAppOptions } from '@atalaya/core';
import { pullRoutes, type PullRoutesOptions } from './routes/pulls.js';
import { TOOL_ID } from './tool.js';

export type BuildAppOptions = Pick<CreateServiceAppOptions, 'internalToken' | 'logger'> &
  PullRoutesOptions;

/** Arma el servicio del revisor. */
export function buildApp(options: BuildAppOptions): FastifyInstance {
  const { gateway, repoProvider, ...service } = options;
  const app = createServiceApp({
    id: TOOL_ID,
    name: 'Revisor de PR',
    description: 'Lee pull requests de GitHub y ayuda a revisarlos con Claude.',
    version: '0.0.0',
    ...service,
  });
  app.register(pullRoutes, { gateway, repoProvider });
  return app;
}
