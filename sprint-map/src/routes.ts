import type { WithTaskReader } from '@atalaya/core';
import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { NO_SPRINT } from '@atalaya/contracts';
import type { GatewayClient } from './gateway-client.js';
import { fullName, openRepo as open, RepoParam, toolSettings } from './repo-access.js';
import type { SnapshotStore } from './snapshots.js';
import { readIssueDetail, readIssueList, readMap, readSprints } from './sprint-data.js';

export interface MapRoutesOptions {
  gateway: GatewayClient;
  jira: WithTaskReader;
  snapshots: SnapshotStore;
  now: () => Date;
}

const repo = RepoParam;
const refresh = z
  .enum(['true', 'false'])
  .default('false')
  .transform((value) => value === 'true');

const sprintsQuery = z.strictObject({ repo, refresh });
const mapQuery = z.strictObject({
  repo,
  refresh,
  sprint: z
    .string()
    .regex(/^(active|[1-9]\d{0,17})$/, 'debe ser «active» o el id de un sprint')
    .default('active'),
});
const issueKey = z.string().regex(/^[A-Z][A-Z0-9_]*-[1-9]\d{0,9}$/, 'no es una clave de issue');
const issueParams = z.object({ key: issueKey });
const flag = z
  .enum(['true', 'false'])
  .default('false')
  .transform((value) => value === 'true');
const listQuery = z.strictObject({
  repo,
  refresh,
  status: z.string().min(1).max(200).optional(),
  assignee: z.string().min(1).max(200).optional(),
  epic: issueKey.optional(),
  sprint: z
    .string()
    .regex(new RegExp(`^(${NO_SPRINT}|[1-9]\\d{0,17})$`), 'debe ser «none» o el id de un sprint')
    .optional(),
  unestimated: flag,
  unassigned: flag,
  blocked: flag,
  q: z.string().max(200).optional(),
  page: z.coerce.number().int().min(1).max(100_000).default(1),
});

export const mapRoutes: FastifyPluginAsync<MapRoutesOptions> = async (app, options) => {
  const { gateway, jira, snapshots, now } = options;

  const openRepo = (name: [string, string]) => open(gateway, name);

  app.get('/sprints', async (request) => {
    const query = sprintsQuery.parse(request.query);
    const { config } = await openRepo(query.repo);
    return jira((reader) => readSprints(reader, config, { refresh: query.refresh }));
  });

  app.get('/maps', async (request) => {
    const query = mapQuery.parse(request.query);
    const found = await openRepo(query.repo);
    const settings = toolSettings(found);
    const map = await jira((reader) =>
      readMap(reader, found.config, {
        sprint: query.sprint,
        threshold: settings.bottleneckThreshold,
        now: now(),
        read: { refresh: query.refresh },
      }),
    );
    snapshots.save(fullName(found), map);
    return map;
  });

  app.get('/issues', async (request) => {
    const { repo: name, refresh: again, page, ...filters } = listQuery.parse(request.query);
    const { config } = await openRepo(name);
    return jira((reader) =>
      readIssueList(reader, config, { filters, page, read: { refresh: again } }),
    );
  });

  app.get('/issues/:key', async (request) => {
    const query = sprintsQuery.parse(request.query);
    const { key } = issueParams.parse(request.params);
    const { config } = await openRepo(query.repo);
    return jira((reader) => readIssueDetail(reader, config, key, { refresh: query.refresh }));
  });
};
