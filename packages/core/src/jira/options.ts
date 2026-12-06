import { z } from 'zod';
import type { JiraOptionsResponse, TaskBoard, TaskStatus } from '@atalaya/contracts';
import type { JiraRequest } from './request.js';

/** Único campo del que se leen los puntos. */
const POINTS_FIELD_NAME = 'story point estimate';

const BOARDS_PAGE_SIZE = 50;
/** Tope de páginas de tableros, para no recorrer sin fin una respuesta que nunca cierra. */
const MAX_BOARD_PAGES = 20;

const fieldsSchema = z.array(
  z.object({
    id: z.string(),
    name: z.string(),
    custom: z.boolean().optional(),
    schema: z.object({ type: z.string().optional() }).optional(),
  }),
);

const linkTypesSchema = z.object({
  issueLinkTypes: z.array(z.object({ name: z.string(), inward: z.string(), outward: z.string() })),
});

const statusesSchema = z.array(
  z.object({
    statuses: z.array(
      z.object({ name: z.string().min(1), statusCategory: z.object({ key: z.string() }) }),
    ),
  }),
);

const boardsSchema = z.object({
  isLast: z.boolean().optional(),
  values: z.array(
    z.object({ id: z.number().int().positive(), name: z.string(), type: z.string() }),
  ),
});

const CATEGORIES: Record<string, TaskStatus['category']> = {
  new: 'todo',
  indeterminate: 'in_progress',
  done: 'done',
};

const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, 'es');

/** El id del campo cambia en cada instancia: se lo reconoce por el nombre. */
async function findPointsField(request: JiraRequest, projectKey: string) {
  const fields = await request.get('/rest/api/3/field', projectKey, fieldsSchema);
  const field = fields.find(
    (candidate) =>
      candidate.custom === true &&
      candidate.schema?.type === 'number' &&
      candidate.name.trim().toLowerCase() === POINTS_FIELD_NAME,
  );
  return field ? { id: field.id, name: field.name } : null;
}

async function listLinkTypes(request: JiraRequest, projectKey: string) {
  const body = await request.get('/rest/api/3/issueLinkType', projectKey, linkTypesSchema);
  return [...body.issueLinkTypes].sort(byName);
}

/** Jira agrupa los estados por tipo de issue: aquí cada nombre aparece una vez. */
export async function listStatuses(
  request: JiraRequest,
  projectKey: string,
): Promise<TaskStatus[]> {
  const path = `/rest/api/3/project/${encodeURIComponent(projectKey)}/statuses`;
  const groups = await request.get(path, projectKey, statusesSchema);
  const statuses = new Map<string, TaskStatus>();
  for (const status of groups.flatMap((group) => group.statuses)) {
    const category = CATEGORIES[status.statusCategory.key] ?? 'todo';
    statuses.set(status.name, { name: status.name, category });
  }
  return [...statuses.values()];
}

/**
 * Los proyectos que administra su equipo informan sus tableros como `simple`: se distinguen
 * pidiendo sus sprints, que Jira rechaza con 400 si el tablero no los admite.
 */
async function supportsSprints(
  request: JiraRequest,
  boardId: number,
  projectKey: string,
): Promise<boolean> {
  const response = await request.send(
    `/rest/agile/1.0/board/${boardId}/sprint?maxResults=1`,
    projectKey,
  );
  if (response.ok) return true;
  if (response.status === 400) return false;
  throw request.error(response.status, projectKey);
}

export async function listProjectBoards(
  request: JiraRequest,
  projectKey: string,
): Promise<TaskBoard[]> {
  const boards: TaskBoard[] = [];
  let startAt = 0;
  for (let page = 0; page < MAX_BOARD_PAGES; page += 1) {
    const query = new URLSearchParams({
      projectKeyOrId: projectKey,
      startAt: String(startAt),
      maxResults: String(BOARDS_PAGE_SIZE),
    });
    const body = await request.get(`/rest/agile/1.0/board?${query}`, projectKey, boardsSchema);
    // De a uno, para no sumar un pico de pedidos al límite de Jira.
    for (const { id, name, type } of body.values) {
      if (type === 'scrum' || type === 'kanban') {
        boards.push({ id: String(id), name, type });
      } else if (type === 'simple') {
        const sprints = await supportsSprints(request, id, projectKey);
        boards.push({ id: String(id), name, type: sprints ? 'scrum' : 'kanban' });
      }
    }
    startAt += body.values.length;
    if (body.isLast !== false || body.values.length === 0) break;
  }
  return boards;
}

export async function getProjectOptions(
  request: JiraRequest,
  projectKey: string,
): Promise<JiraOptionsResponse> {
  const [pointsField, linkTypes, statuses, boards] = await Promise.all([
    findPointsField(request, projectKey),
    listLinkTypes(request, projectKey),
    listStatuses(request, projectKey),
    listProjectBoards(request, projectKey),
  ]);
  return { boards, pointsField, linkTypes, statuses };
}
