import type { FastifyInstance } from 'fastify';
import { SprintMapSettings } from '@atalaya/contracts';
import {
  createServiceApp,
  settingsValidator,
  type CreateServiceAppOptions,
  type Db,
} from '@atalaya/core';
import type { GatewayClient } from './gateway-client.js';
import type { WithJira } from './jira.js';
import { mapRoutes } from './routes.js';
import { SnapshotStore } from './snapshots.js';
import { TOOL_ID } from './tool.js';

export type BuildAppOptions = Pick<CreateServiceAppOptions, 'internalToken' | 'logger'> & {
  gateway: GatewayClient;
  jira: WithJira;
  /** Base ya migrada (ver `migrate`). */
  db: Db;
  /** Para los tests. */
  now?: () => Date;
};

/** Arma el servicio del mapa del sprint. */
export function buildApp(options: BuildAppOptions): FastifyInstance {
  const { internalToken, logger, gateway, jira, db, now = () => new Date() } = options;
  const app = createServiceApp({
    id: TOOL_ID,
    name: 'Mapa del sprint',
    description: 'Muestra las historias del sprint con sus bloqueos, camino crítico y riesgos.',
    version: '0.0.0',
    internalToken,
    logger,
    defaultSettings: SprintMapSettings.parse({}),
    validateSettings: settingsValidator(SprintMapSettings),
  });
  app.register(mapRoutes, { gateway, jira, snapshots: new SnapshotStore(db), now });
  return app;
}
