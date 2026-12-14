import { z } from 'zod';
import type { JiraConfig, TaskAssignee, TaskStatus, TaskStatusCategory } from '@atalaya/contracts';
import { AppError } from '../lib/errors.js';
import { translateIssueStatus } from './errors.js';
import { ISSUE_KEY } from './issues.js';
import type { JiraRequest } from './request.js';

/** Lo que hace falta para ofrecer una edición (ATAL-78): a quién asignar y a qué estados pasar. */

const PAGE_SIZE = 100;
const MAX_PAGES = 10;

const usersSchema = z.array(
  z.looseObject({
    accountId: z.string().min(1),
    displayName: z.string().optional(),
    accountType: z.string().optional(),
    active: z.boolean().optional(),
  }),
);
const transitionsSchema = z.looseObject({
  transitions: z.array(
    z.looseObject({
      to: z
        .looseObject({
          name: z.string().optional(),
          statusCategory: z.looseObject({ key: z.string().optional() }).optional(),
        })
        .optional(),
    }),
  ),
});

const CATEGORIES: Record<string, TaskStatusCategory> = {
  new: 'todo',
  indeterminate: 'in_progress',
  done: 'done',
};

export interface EditingReader {
  listAssignableUsers(jira: JiraConfig): Promise<TaskAssignee[]>;
  listTransitions(jira: JiraConfig, key: string): Promise<TaskStatus[]>;
}

export function createEditingReader(request: JiraRequest): EditingReader {
  async function get<T>(
    path: string,
    projectKey: string,
    schema: z.ZodType<T>,
    issueKey?: string,
  ): Promise<T> {
    const res = await request.send(path, projectKey, { retry: true });
    if (!res.ok) throw translateIssueStatus(res.status, projectKey, { issueKey });
    const parsed = schema.safeParse(await res.json().catch(() => null));
    if (!parsed.success) {
      throw new AppError('JIRA_UNAVAILABLE', 'Jira respondió con un formato inesperado.', 502);
    }
    return parsed.data;
  }

  return {
    /** Personas activas a las que se les puede asignar un issue del proyecto, por nombre. */
    async listAssignableUsers(jira) {
      const users = new Map<string, TaskAssignee>();
      for (let page = 0; page < MAX_PAGES; page += 1) {
        const query = new URLSearchParams({
          project: jira.projectKey,
          startAt: String(page * PAGE_SIZE),
          maxResults: String(PAGE_SIZE),
        });
        const found = await get(
          `/rest/api/3/user/assignable/search?${query.toString()}`,
          jira.projectKey,
          usersSchema,
        );
        for (const user of found) {
          // Las cuentas de aplicaciones no son personas del equipo.
          if (user.active === false || user.accountType === 'app') continue;
          users.set(user.accountId, { id: user.accountId, name: user.displayName ?? '' });
        }
        if (found.length < PAGE_SIZE) break;
      }
      return [...users.values()].sort((a, b) => a.name.localeCompare(b.name, 'es'));
    },

    /** Los estados a los que Jira deja pasar el issue desde el que tiene ahora. */
    async listTransitions(jira, key) {
      if (!ISSUE_KEY.test(key) || !key.startsWith(`${jira.projectKey}-`)) {
        throw translateIssueStatus(404, jira.projectKey, { issueKey: key });
      }
      const path = `/rest/api/3/issue/${encodeURIComponent(key)}/transitions`;
      const { transitions } = await get(path, jira.projectKey, transitionsSchema, key);
      const statuses = new Map<string, TaskStatus>();
      for (const { to } of transitions) {
        if (!to?.name) continue;
        const category = jira.doneStatuses.includes(to.name)
          ? 'done'
          : (CATEGORIES[to.statusCategory?.key ?? ''] ?? 'todo');
        statuses.set(to.name, { name: to.name, category });
      }
      return [...statuses.values()];
    },
  };
}
