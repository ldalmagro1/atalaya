import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import {
  isToolEnabled,
  NO_SPRINT,
  RepoName,
  RepoOwner,
  SprintMapSettings,
  type Repo,
} from '@atalaya/contracts';
import { AppError } from '@atalaya/core';
import type { GatewayClient } from './gateway-client.js';
import type { WithJira } from './jira.js';
import type { SnapshotStore } from './snapshots.js';
import { readIssueDetail, readIssueList, readMap, readSprints } from './sprint-data.js';
import { TOOL_ID } from './tool.js';

export interface MapRoutesOptions {
  gateway: GatewayClient;
  jira: WithJira;
  snapshots: SnapshotStore;
  now: () => Date;
}

const repo = z
  .string()
  .transform((value) => value.split('/'))
  .pipe(z.tuple([RepoOwner, RepoName]));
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

  /** Antes de tocar Jira: el repo está dado de alta, con la herramienta habilitada y vinculado. */
  async function openRepo([owner, name]: [string, string]): Promise<Repo> {
    const found = await gateway.getRepo({ owner, name });
    if (!isToolEnabled(found.config, TOOL_ID)) {
      throw new AppError(
        'TOOL_DISABLED',
        `El mapa del sprint está deshabilitado en ${found.owner}/${found.name}.`,
        403,
      );
    }
    if (!found.config.jira) {
      throw new AppError(
        'JIRA_NOT_LINKED',
        'El repositorio no tiene un proyecto de Jira vinculado: elíjalo en su configuración.',
        400,
      );
    }
    return found;
  }

  app.get('/sprints', async (request) => {
    const query = sprintsQuery.parse(request.query);
    const { config } = await openRepo(query.repo);
    return jira((reader) => readSprints(reader, config, { refresh: query.refresh }));
  });

  app.get('/maps', async (request) => {
    const query = mapQuery.parse(request.query);
    const found = await openRepo(query.repo);
    const saved = SprintMapSettings.safeParse(found.config.tools[TOOL_ID]?.settings ?? {});
    const settings = saved.success ? saved.data : SprintMapSettings.parse({});
    const map = await jira((reader) =>
      readMap(reader, found.config, {
        sprint: query.sprint,
        threshold: settings.bottleneckThreshold,
        now: now(),
        read: { refresh: query.refresh },
      }),
    );
    snapshots.save(`${found.owner}/${found.name}`, map);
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
