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
import { editRoutes } from './edit/routes.js';
import { summaryPrompt } from './mcp/prompt.js';
import { summaryTools } from './mcp/tools.js';
import { mapRoutes } from './routes.js';
import { SnapshotStore } from './snapshots.js';
import { StateReadStore } from './summaries/reads.js';
import { summaryRoutes } from './summaries/routes.js';
import { SummaryStore } from './summaries/store.js';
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
  const snapshots = new SnapshotStore(db);
  const reads = new StateReadStore(db);
  const summaries = new SummaryStore(db);
  const app = createServiceApp({
    id: TOOL_ID,
    name: 'Mapa del sprint',
    description: 'Muestra las historias del sprint con sus bloqueos, camino crítico y riesgos.',
    version: '0.0.0',
    internalToken,
    logger,
    defaultSettings: SprintMapSettings.parse({}),
    validateSettings: settingsValidator(SprintMapSettings),
    mcp: {
      tools: summaryTools({ gateway, jira, snapshots, reads, summaries, now }),
      prompts: [summaryPrompt],
    },
  });
  app.register(mapRoutes, { gateway, jira, snapshots, now });
  app.register(editRoutes, { gateway, jira });
  app.register(summaryRoutes, { gateway, jira, snapshots, summaries, now });
  return app;
}
