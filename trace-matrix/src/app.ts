import type { FastifyInstance } from 'fastify';
import { TraceMatrixSettings } from '@atalaya/contracts';
import {
  createServiceApp,
  settingsValidator,
  type CreateServiceAppOptions,
  type Db,
  type RepoProvider,
} from '@atalaya/core';
import type { GatewayClient } from './gateway-client.js';
import { scanRoutes } from './routes.js';
import { ScanStore } from './scan/store.js';
import { TOOL_ID } from './tool.js';

export type BuildAppOptions = Pick<CreateServiceAppOptions, 'internalToken' | 'logger'> & {
  gateway: GatewayClient;
  /** `null` sin `GITHUB_TOKEN`. */
  provider: RepoProvider | null;
  /** Base ya migrada (ver `migrate`). */
  db: Db;
  /** Para los tests. */
  now?: () => Date;
};

/** Arma el servicio de la matriz de trazabilidad. */
export function buildApp(options: BuildAppOptions): FastifyInstance {
  const { internalToken, logger, gateway, provider, db, now = () => new Date() } = options;
  const app = createServiceApp({
    id: TOOL_ID,
    name: 'Matriz de trazabilidad',
    description:
      'Encuentra qué issues de Jira aparecen en ramas, commits, pull requests y pruebas del repositorio.',
    version: '0.0.0',
    internalToken,
    logger,
    defaultSettings: TraceMatrixSettings.parse({}),
    validateSettings: settingsValidator(TraceMatrixSettings),
  });
  app.register(scanRoutes, { gateway, provider, scans: new ScanStore(db), now });
  return app;
}
