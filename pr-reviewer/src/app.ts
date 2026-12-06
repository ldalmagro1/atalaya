import type { FastifyInstance } from 'fastify';
import { createServiceApp, type CreateServiceAppOptions, type Db } from '@atalaya/core';
import { reviewPrompt } from './mcp/prompt.js';
import { reviewTools, type ReviewToolsOptions } from './mcp/tools.js';
import { createPublisher } from './reviews/publish.js';
import { ReviewStore } from './reviews/store.js';
import { inputSizeRoutes } from './routes/input-size.js';
import { publishRoutes } from './routes/publish.js';
import { pullRoutes } from './routes/pulls.js';
import { reviewRoutes } from './routes/reviews.js';
import { TOOL_ID } from './tool.js';

export type BuildAppOptions = Pick<CreateServiceAppOptions, 'internalToken' | 'logger'> &
  Pick<
    ReviewToolsOptions,
    'gateway' | 'repoProvider' | 'maxFileChars' | 'webBaseUrl' | 'partChars'
  > & {
    /** Tamaño del pedido a partir del cual la web avisa; no limita nada. */
    warnInputChars: number;
    /** Base ya migrada (ver `migrate`). */
    db: Db;
  };

/** Arma el servicio del revisor. */
export function buildApp(options: BuildAppOptions): FastifyInstance {
  const { internalToken, logger, db, warnInputChars, ...review } = options;
  const { gateway, repoProvider } = review;
  const store = new ReviewStore(db);
  const publisher = createPublisher({ gateway, repoProvider, store });
  const app = createServiceApp({
    id: TOOL_ID,
    name: 'Revisor de PR',
    description: 'Lee pull requests de GitHub y ayuda a revisarlos con Claude.',
    version: '0.0.0',
    internalToken,
    logger,
    mcp: {
      tools: reviewTools({ ...review, store, secret: internalToken }),
      prompts: [reviewPrompt],
    },
  });
  app.register(pullRoutes, { gateway, repoProvider });
  app.register(inputSizeRoutes, {
    gateway,
    repoProvider,
    store,
    maxFileChars: review.maxFileChars,
    warnInputChars,
  });
  app.register(reviewRoutes, { store, isPublishing: publisher.isPublishing });
  app.register(publishRoutes, { publisher });
  return app;
}
