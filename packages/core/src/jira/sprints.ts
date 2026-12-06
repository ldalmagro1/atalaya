import { z } from 'zod';
import type { JiraConfig, TaskSprint, TaskSprintState } from '@atalaya/contracts';
import { AppError } from '../lib/errors.js';
import { boardNotConfigured, jiraQueryMessage, translateIssueStatus } from './errors.js';
import type { JiraRequest } from './request.js';

const PAGE_SIZE = 50;
/** Tope de páginas de sprints, para no recorrer sin fin una respuesta que nunca cierra. */
const MAX_SPRINT_PAGES = 50;

const sprintsSchema = z.looseObject({
  isLast: z.boolean().optional(),
  values: z.array(
    z.looseObject({
      id: z.number().int().positive(),
      name: z.string(),
      state: z.enum(['future', 'active', 'closed']),
      goal: z.string().nullish(),
      startDate: z.string().nullish(),
      endDate: z.string().nullish(),
      completeDate: z.string().nullish(),
    }),
  ),
});

/** El tablero configurado, o `JIRA_BOARD_NOT_CONFIGURED`. */
export function requireBoard(jira: JiraConfig): string {
  if (!jira.boardId) throw boardNotConfigured();
  return jira.boardId;
}

/** Sprints del tablero configurado, paginados con `startAt`, en el orden de Jira (por id). */
export async function listBoardSprints(
  request: JiraRequest,
  jira: JiraConfig,
  state?: TaskSprintState,
): Promise<TaskSprint[]> {
  const boardId = requireBoard(jira);
  const projectKey = jira.projectKey;
  const sprints: TaskSprint[] = [];
  let startAt = 0;
  for (let page = 0; page < MAX_SPRINT_PAGES; page += 1) {
    const query = new URLSearchParams({ startAt: String(startAt), maxResults: String(PAGE_SIZE) });
    if (state) query.set('state', state);
    const path = `/rest/agile/1.0/board/${encodeURIComponent(boardId)}/sprint?${query}`;
    const res = await request.send(path, projectKey, { retry: true });
    if (!res.ok) {
      // El tablero guardado puede haberse borrado o la cuenta perder el acceso.
      if (res.status === 403 || res.status === 404) {
        throw new AppError(
          'JIRA_BOARD_NOT_FOUND',
          'El tablero configurado ya no existe o la cuenta no tiene permiso para verlo: elíjalo de nuevo en la configuración.',
          404,
        );
      }
      // Un tablero kanban no admite sprints: Jira responde 400.
      if (res.status === 400) {
        const detail = await jiraQueryMessage(res);
        throw new AppError(
          'JIRA_BOARD_NO_SPRINTS',
          `El tablero configurado no admite sprints${detail ? `: ${detail}` : '.'}`,
          400,
        );
      }
      throw translateIssueStatus(res.status, projectKey);
    }
    let body: unknown;
    try {
      body = await res.json();
    } catch {
      throw request.error(null, projectKey);
    }
    const parsed = sprintsSchema.safeParse(body);
    if (!parsed.success) {
      throw new AppError('JIRA_UNAVAILABLE', 'Jira respondió con un formato inesperado.', 502);
    }
    for (const raw of parsed.data.values) {
      sprints.push({
        id: String(raw.id),
        boardId,
        name: raw.name,
        state: raw.state,
        goal: raw.goal ? raw.goal : null,
        startDate: raw.startDate ?? null,
        endDate: raw.endDate ?? null,
        completeDate: raw.completeDate ?? null,
      });
    }
    startAt += parsed.data.values.length;
    if (parsed.data.isLast !== false || parsed.data.values.length === 0) break;
  }
  return sprints;
}
