import type { WithTaskReader } from '@atalaya/core';
import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import type { SprintSummaryLatest } from '@atalaya/contracts';
import type { GatewayClient } from '../gateway-client.js';
import { fullName, openRepo, RepoParam, toolSettings } from '../repo-access.js';
import type { SnapshotStore } from '../snapshots.js';
import { findSprint, readMap } from '../sprint-data.js';
import { compareIssueSets } from './compare.js';
import type { SummaryStore } from './store.js';

export interface SummaryRoutesOptions {
  gateway: GatewayClient;
  jira: WithTaskReader;
  snapshots: SnapshotStore;
  summaries: SummaryStore;
  now: () => Date;
}

const latestQuery = z.strictObject({
  repo: RepoParam,
  sprint: z
    .string()
    .regex(/^(active|[1-9]\d{0,17})$/, 'debe ser «active» o el id de un sprint')
    .default('active'),
});

const EMPTY: SprintSummaryLatest = { summary: null, changed: false, added: [], removed: [] };

export const summaryRoutes: FastifyPluginAsync<SummaryRoutesOptions> = async (app, options) => {
  const { gateway, jira, snapshots, summaries, now } = options;

  /**
   * El último resumen del sprint y las historias que entraron o salieron desde entonces. Compara
   * con la última instantánea del mapa (la que acaba de leer la web); si no hay, lee el mapa.
   */
  app.get('/summaries/latest', async (request): Promise<SprintSummaryLatest> => {
    const query = latestQuery.parse(request.query);
    const found = await openRepo(gateway, query.repo);
    const repo = fullName(found);
    const sprintId =
      query.sprint === 'active'
        ? await jira(async (reader) => {
            const sprints = await reader.listSprints(found.config, { refresh: false });
            return findSprint(sprints.data, 'active').id;
          })
        : query.sprint;

    const summary = summaries.latest(repo, sprintId);
    if (!summary) return EMPTY;

    let map = snapshots.read(repo, sprintId);
    if (!map) {
      const read = await jira((reader) =>
        readMap(reader, found.config, {
          sprint: sprintId,
          threshold: toolSettings(found).bottleneckThreshold,
          now: now(),
          read: { refresh: false },
        }),
      );
      snapshots.save(repo, read);
      map = read;
    }
    const current = map.nodes
      .filter((node) => !node.external)
      .map((node) => ({ key: node.key, title: node.title }));
    return { summary, ...compareIssueSets(summary.issues, current) };
  });
};
