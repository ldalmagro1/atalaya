import {
  BLOCK_CYCLE,
  type ChangeOp,
  RepoConfig,
  SprintMapAction,
  TaskIssue,
  TaskIssueChanges,
  type TaskSprint,
} from '@atalaya/contracts';
import { AppError, type CachedTaskReader } from '@atalaya/core';

/**
 * De una acción del mapa al `ChangeSet` (ATAL-78). El `before` se lee de Jira sin caché: es lo que
 * la vista previa compara para avisar de un conflicto y lo que permite deshacer.
 */

export interface BuiltChange {
  title: string;
  ops: ChangeOp[];
}

/** Lo que escribe el lector de Jira en lugar de un contenido que no soporta (adf.ts de core). */
const UNSUPPORTED_TEXT = '[contenido no soportado]';

const fail = (code: string, message: string, status = 400) => new AppError(code, message, status);
const noChanges = () => fail('NO_CHANGES', 'Jira ya está así: no hay nada que cambiar.');
const quoted = (text: string) => `«${text.length > 80 ? `${text.slice(0, 80)}…` : text}»`;
const normText = (text: string | null) => (text ?? '').replace(/\r\n/g, '\n').trim();

/** Los valores actuales, sin caché; si Jira no responde no se propone sobre un dato viejo. */
async function current<T>(read: Promise<{ data: T; stale: boolean }>): Promise<T> {
  const result = await read;
  if (result.stale) {
    throw fail(
      'JIRA_UNAVAILABLE',
      'No se pudo conectar con Jira para leer los valores actuales. Reintente más tarde.',
      502,
    );
  }
  return result.data;
}

/** El primer sprint futuro: por fecha de inicio y, sin ella, por orden de creación. */
export function nextSprint(sprints: TaskSprint[]): TaskSprint | null {
  const future = sprints.filter((sprint) => sprint.state === 'future');
  const rank = (sprint: TaskSprint) =>
    sprint.startDate ? Date.parse(sprint.startDate) : Number.MAX_SAFE_INTEGER;
  return future.sort((a, b) => rank(a) - rank(b) || Number(a.id) - Number(b.id))[0] ?? null;
}

function destinationSprint(sprints: TaskSprint[], wanted: 'current' | 'next'): TaskSprint {
  const sprint =
    wanted === 'current'
      ? sprints.find((candidate) => candidate.state === 'active')
      : nextSprint(sprints);
  if (sprint) return sprint;
  throw fail(
    'SPRINT_NOT_FOUND',
    wanted === 'current'
      ? 'El tablero no tiene un sprint activo.'
      : 'El tablero no tiene un sprint siguiente: créalo en Jira.',
    404,
  );
}

function requirePointsField(config: RepoConfig): void {
  if (!config.jira?.storyPointsField) {
    throw fail(
      'POINTS_NOT_CONFIGURED',
      'El repositorio no tiene configurado el campo de puntos de Jira.',
    );
  }
}

/**
 * Un bloqueo se escribe desde el issue del proyecto; si el que bloquea es de otro proyecto, se
 * escribe desde el bloqueado.
 */
function linkOp(config: RepoConfig, from: string, to: string) {
  if (from === to) throw fail('INVALID_LINK', 'Una historia no puede bloquearse a sí misma.');
  const own = (key: string) => key.startsWith(`${config.jira?.projectKey}-`);
  if (own(from)) return { key: from, link: { type: 'blocks' as const, key: to } };
  if (own(to)) return { key: to, link: { type: 'is_blocked_by' as const, key: from } };
  throw fail('INVALID_LINK', 'Alguna de las dos historias tiene que ser de este proyecto.');
}

/** Los campos pedidos que difieren de lo que hay en Jira, con su antes y su después. */
function fieldChanges(
  issue: TaskIssue,
  wanted: Extract<SprintMapAction, { type: 'update' }>['changes'],
): { before: TaskIssueChanges; after: TaskIssueChanges } {
  const before: TaskIssueChanges = {};
  const after: TaskIssueChanges = {};
  if (wanted.title !== undefined && wanted.title !== issue.summary.trim()) {
    before.summary = issue.summary;
    after.summary = wanted.title;
  }
  if (
    wanted.description !== undefined &&
    normText(wanted.description) !== normText(issue.description)
  ) {
    if (issue.descriptionLocked || issue.description?.includes(UNSUPPORTED_TEXT)) {
      throw fail(
        'DESCRIPTION_NOT_EDITABLE',
        'La descripción tiene contenido que Atalaya no puede reescribir: edítala en Jira.',
      );
    }
    before.description = issue.description;
    after.description = normText(wanted.description) === '' ? null : wanted.description;
  }
  if (wanted.points !== undefined && wanted.points !== issue.points) {
    before.points = issue.points;
    after.points = wanted.points;
  }
  const assignee = issue.assignee?.id ?? null;
  if (wanted.assigneeId !== undefined && wanted.assigneeId !== assignee) {
    before.assigneeId = assignee;
    after.assigneeId = wanted.assigneeId;
  }
  return { before, after };
}

export interface Block {
  from: string;
  to: string;
}

/** El camino por el que `start` ya bloquea a `end`, directa o indirectamente; `null` si no. */
export function blockPath(blocks: Block[], start: string, end: string): string[] | null {
  const next = new Map<string, string[]>();
  for (const { from, to } of blocks) next.set(from, [...(next.get(from) ?? []), to]);
  const queue: string[][] = [[start]];
  const seen = new Set([start]);
  for (let path = queue.shift(); path; path = queue.shift()) {
    const last = path[path.length - 1]!;
    if (last === end) return path;
    for (const to of next.get(last) ?? []) {
      if (!seen.has(to)) {
        seen.add(to);
        queue.push([...path, to]);
      }
    }
  }
  return null;
}

const blocksOf = (issues: TaskIssue[]): Block[] =>
  issues.flatMap((issue) =>
    issue.links.flatMap((link) => {
      if (link.type === 'blocks') return [{ from: issue.key, to: link.key }];
      if (link.type === 'is_blocked_by') return [{ from: link.key, to: issue.key }];
      return [];
    }),
  );

/** «A bloquea a B» cierra un ciclo si B ya bloquea a A, por cualquier camino del proyecto. */
async function checkCycle(
  reader: CachedTaskReader,
  config: RepoConfig,
  block: Block,
  pending: Block[],
): Promise<void> {
  // Sin caché: un bloqueo recién puesto en Jira también cuenta.
  const project = await current(
    reader.searchIssues(config, { scope: 'project' }, { refresh: true }),
  );
  const path = blockPath([...blocksOf(project.issues), ...pending], block.to, block.from);
  if (!path) return;
  throw fail(
    BLOCK_CYCLE,
    `Se formaría un ciclo de bloqueo: ${[block.from, ...path].join(' → ')}.`,
    409,
  );
}

export interface BuildOptions {
  acceptCycle?: boolean | undefined;
  pendingBlocks?: Block[] | undefined;
}

export async function buildChange(
  reader: CachedTaskReader,
  config: RepoConfig,
  action: SprintMapAction,
  options: BuildOptions = {},
): Promise<BuiltChange> {
  const fresh = { refresh: true };
  const issueNow = (key: string) => current(reader.getIssue(config, key, fresh));
  const sprintsNow = () => current(reader.listSprints(config, fresh));

  switch (action.type) {
    case 'create': {
      if (action.points !== undefined) requirePointsField(config);
      const sprint =
        action.destination === 'backlog'
          ? null
          : destinationSprint(await sprintsNow(), action.destination);
      return {
        title: `Crear la historia ${quoted(action.title)}`,
        ops: [
          {
            type: 'create_issue',
            draft: {
              type: 'story',
              summary: action.title,
              ...(normText(action.description ?? '') ? { description: action.description } : {}),
              ...(action.points !== undefined ? { points: action.points } : {}),
              ...(action.assigneeId ? { assigneeId: action.assigneeId } : {}),
              ...(action.epicKey ? { parentKey: action.epicKey } : {}),
            },
            ...(sprint ? { sprintId: sprint.id } : {}),
          },
        ],
      };
    }

    case 'update': {
      if (action.changes.points !== undefined) requirePointsField(config);
      const issue = await issueNow(action.key);
      const { before, after } = fieldChanges(issue, action.changes);
      const ops: ChangeOp[] = [];
      if (Object.keys(after).length > 0) {
        ops.push({ type: 'update_fields', key: action.key, before, after });
      }
      const status = action.status;
      if (status && status.toLowerCase() !== issue.status.name.toLowerCase()) {
        const allowed = await current(reader.listTransitions(config, action.key, fresh));
        const target = allowed.find((item) => item.name.toLowerCase() === status.toLowerCase());
        if (!target) {
          throw fail(
            'JIRA_TRANSITION_NOT_AVAILABLE',
            `${action.key} no puede pasar a «${status}» desde su estado actual.`,
            409,
          );
        }
        ops.push({
          type: 'transition',
          key: action.key,
          before: issue.status.name,
          after: target.name,
        });
      }
      if (ops.length === 0) throw noChanges();
      return { title: `Editar ${action.key}`, ops };
    }

    case 'add_link':
    case 'remove_link': {
      const { key, link } = linkOp(config, action.from, action.to);
      const issue = await issueNow(key);
      const exists = issue.links.some((item) => item.type === link.type && item.key === link.key);
      const adding = action.type === 'add_link';
      if (adding && exists) {
        throw fail('LINK_EXISTS', `${action.from} ya bloquea a ${action.to} en Jira.`, 409);
      }
      if (!adding && !exists) {
        throw fail('LINK_NOT_FOUND', `${action.from} ya no bloquea a ${action.to} en Jira.`, 404);
      }
      if (adding && !options.acceptCycle) {
        await checkCycle(reader, config, action, options.pendingBlocks ?? []);
      }
      return {
        title: adding
          ? `${action.from} bloquea a ${action.to}`
          : `Quitar el bloqueo de ${action.from} a ${action.to}`,
        ops: [{ type: action.type, key, link }],
      };
    }

    case 'move': {
      const issue = await issueNow(action.key);
      const sprints = await sprintsNow();
      const open = new Set(sprints.filter((s) => s.state !== 'closed').map((s) => s.id));
      const sprintId = issue.sprintIds.find((id) => open.has(id)) ?? null;
      const before = [{ key: action.key, sprintId }];
      if (action.destination === 'backlog') {
        if (sprintId === null) throw noChanges();
        return {
          title: `Mover ${action.key} al backlog`,
          ops: [{ type: 'move_to_backlog', keys: [action.key], before }],
        };
      }
      const target = destinationSprint(sprints, 'next');
      if (sprintId === target.id) throw noChanges();
      return {
        title: `Mover ${action.key} al sprint siguiente`,
        ops: [{ type: 'move_to_sprint', sprintId: target.id, keys: [action.key], before }],
      };
    }
  }
}
