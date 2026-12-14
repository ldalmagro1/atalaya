import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import {
  SprintMapChangeRequest,
  WARNING_ASSIGNEES_UNAVAILABLE,
  type BacklogChangeCreated,
  type Repo,
  type SprintMapEditOptions,
  type SprintMapTransitions,
  type TaskAssignee,
  type TaskSprint,
} from '@atalaya/contracts';
import { AppError, type CachedTaskReader } from '@atalaya/core';
import { compareKeys } from '../analysis/graph.js';
import { initials } from '../analysis/progress.js';
import type { GatewayClient } from '../gateway-client.js';
import type { WithJira } from '../jira.js';
import { openRepo, RepoParam } from '../repo-access.js';
import { TOOL_ID } from '../tool.js';
import { buildChange, nextSprint } from './build.js';

export interface EditRoutesOptions {
  gateway: GatewayClient;
  jira: WithJira;
}

const query = z.strictObject({ repo: RepoParam });
const keyParams = z.object({
  key: z.string().regex(/^[A-Z][A-Z0-9_]*-[1-9]\d{0,9}$/, 'no es una clave de issue'),
});

/** Sin permiso para listar personas se puede editar todo lo demás. */
async function assignees(
  reader: CachedTaskReader,
  repo: Repo,
): Promise<{ people: TaskAssignee[]; warnings: string[] }> {
  try {
    const { data } = await reader.listAssignableUsers(repo.config);
    return { people: data, warnings: [] };
  } catch (error) {
    const denied =
      error instanceof AppError &&
      ['JIRA_SCOPE_MISSING', 'JIRA_FORBIDDEN', 'JIRA_PROJECT_NOT_FOUND'].includes(error.code);
    if (!denied) throw error;
    return { people: [], warnings: [WARNING_ASSIGNEES_UNAVAILABLE] };
  }
}

/** Los sprints del tablero; sin tablero o mal configurado, ninguno. */
async function boardSprints(reader: CachedTaskReader, repo: Repo): Promise<TaskSprint[]> {
  if (!repo.config.jira?.boardId) return [];
  try {
    return (await reader.listSprints(repo.config)).data;
  } catch (error) {
    if (error instanceof AppError && error.code.startsWith('JIRA_BOARD_')) return [];
    throw error;
  }
}

const ref = (sprint: TaskSprint | null | undefined) =>
  sprint ? { id: sprint.id, name: sprint.name } : null;

/**
 * Edición desde el mapa (ATAL-78). No son herramientas MCP y no escriben en Jira: proponen un
 * cambio pendiente en el gateway, que la web aplica tras la vista previa.
 */
export const editRoutes: FastifyPluginAsync<EditRoutesOptions> = async (app, options) => {
  const { gateway, jira } = options;

  async function openWritable(name: [string, string]): Promise<Repo> {
    const repo = await openRepo(gateway, name);
    if (!repo.config.jira?.writeEnabled) {
      throw new AppError(
        'WRITE_DISABLED',
        `La escritura en Jira está deshabilitada para ${repo.owner}/${repo.name}: habilítela en la configuración del repositorio.`,
        403,
      );
    }
    return repo;
  }

  app.get('/edit-options', async (request): Promise<SprintMapEditOptions> => {
    const repo = await openWritable(query.parse(request.query).repo);
    return jira(async (reader) => {
      const { people, warnings } = await assignees(reader, repo);
      const issues = await reader.searchIssues(repo.config, { scope: 'project' });
      const sprints = await boardSprints(reader, repo);
      return {
        assignees: people.map((person) => ({ ...person, initials: initials(person.name) })),
        epics: issues.data.issues
          .filter((issue) => issue.type === 'epic' && issue.status.category !== 'done')
          .sort((a, b) => compareKeys(a.key, b.key))
          .map((issue) => ({ key: issue.key, title: issue.summary })),
        activeSprint: ref(sprints.find((sprint) => sprint.state === 'active')),
        nextSprint: ref(nextSprint(sprints)),
        warnings,
      };
    });
  });

  app.get('/issues/:key/transitions', async (request): Promise<SprintMapTransitions> => {
    const repo = await openWritable(query.parse(request.query).repo);
    const { key } = keyParams.parse(request.params);
    return jira(async (reader) => ({
      statuses: (await reader.listTransitions(repo.config, key, { refresh: true })).data,
    }));
  });

  app.post('/changes', async (request, reply): Promise<BacklogChangeCreated> => {
    const repo = await openWritable(query.parse(request.query).repo);
    const { action, ...options } = SprintMapChangeRequest.parse(request.body);
    const change = await jira((reader) => buildChange(reader, repo.config, action, options));
    const created = await gateway.registerChange({
      repoId: repo.id,
      originTool: TOOL_ID,
      ...change,
    });
    return reply.code(201).send(created);
  });
};
