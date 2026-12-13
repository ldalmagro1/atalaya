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
import { INTERRUPTED, ScanRunner } from './scan/runner.js';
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
  const scans = new ScanStore(db);
  // Un escaneo que quedó en curso es de antes de este arranque: el reinicio lo cortó.
  scans.interruptRunning(INTERRUPTED, now().toISOString());
  const runner = new ScanRunner(scans, now, app.log);
  // `preClose` corre antes que los `onClose` (como el que cierra la base en `index.ts`).
  app.addHook('preClose', async () => {
    await runner.idle();
  });
  app.register(scanRoutes, { gateway, provider, scans, runner });
  return app;
}
