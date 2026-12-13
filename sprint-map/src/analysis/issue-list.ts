import {
  NO_SPRINT,
  type SprintMapAssignee,
  type SprintMapListItem,
  type SprintMapListOptions,
  type TaskIssue,
  type TaskSprint,
} from '@atalaya/contracts';
import { compareKeys } from './graph.js';
import { blockEdges, linkStatuses, sprintStories } from './map.js';
import { initials, phaseOf } from './progress.js';

/** Los filtros del listado; se combinan todos. */
export interface IssueFilters {
  /** Nombre del estado en Jira. */
  status?: string | undefined;
  /** Id del responsable. */
  assignee?: string | undefined;
  /** Clave de la épica. */
  epic?: string | undefined;
  /** Id de un sprint, o `none`. */
  sprint?: string | undefined;
  unestimated?: boolean;
  unassigned?: boolean;
  blocked?: boolean;
  /** Texto libre: clave, título o descripción. */
  q?: string | undefined;
}

/** Sin mayúsculas ni tildes, para que «revision» encuentre «Revisión». */
const fold = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

const assigneeOf = (issue: TaskIssue): SprintMapAssignee | null =>
  issue.assignee ? { ...issue.assignee, initials: initials(issue.assignee.name) } : null;

/**
 * Las que tienen un bloqueo directo sin terminar, con la misma regla que el mapa: uno de estado
 * desconocido cuenta como pendiente y `unknown` lo dice.
 */
function blocking(all: TaskIssue[], stories: TaskIssue[]) {
  const known = new Map(all.map((issue) => [issue.key, issue.status]));
  const linked = linkStatuses(stories);
  const statusOf = (key: string) => known.get(key) ?? linked.get(key);
  const pending = (key: string) => statusOf(key)?.category !== 'done';
  const edges = blockEdges(stories).filter(([from, to]) => pending(from) && pending(to));
  // `to` puede ser algo de fuera del listado: solo interesan las historias.
  const listed = new Set(stories.map((issue) => issue.key));
  const own = edges.filter(([, to]) => listed.has(to));
  return {
    blocked: new Set(own.map(([, to]) => to)),
    unknown: own.some(([from]) => !statusOf(from)),
  };
}

function matches(
  issue: TaskIssue,
  filters: IssueFilters,
  blocked: Set<string>,
  text: string,
): boolean {
  const { status, assignee, epic, sprint } = filters;
  return (
    (status === undefined || issue.status.name === status) &&
    (assignee === undefined || issue.assignee?.id === assignee) &&
    (epic === undefined || issue.epicKey === epic) &&
    (sprint === undefined ||
      (sprint === NO_SPRINT ? issue.sprintIds.length === 0 : issue.sprintIds.includes(sprint))) &&
    (!filters.unestimated || issue.points === null) &&
    (!filters.unassigned || issue.assignee === null) &&
    (!filters.blocked || blocked.has(issue.key)) &&
    (text === '' ||
      [issue.key, issue.summary, issue.description ?? ''].some((value) =>
        fold(value).includes(text),
      ))
  );
}

function options(
  all: TaskIssue[],
  stories: TaskIssue[],
  sprints: TaskSprint[],
): SprintMapListOptions {
  const assignees = new Map<string, SprintMapAssignee>();
  for (const issue of stories) {
    const assignee = assigneeOf(issue);
    if (assignee) assignees.set(assignee.id, assignee);
  }
  const titles = new Map(all.map((issue) => [issue.key, issue.summary]));
  const epics = [...new Set(stories.flatMap((issue) => issue.epicKey ?? []))].sort(compareKeys);
  return {
    statuses: [...new Set(stories.map((issue) => issue.status.name))].sort((a, b) =>
      a.localeCompare(b, 'es'),
    ),
    assignees: [...assignees.values()].sort((a, b) => a.name.localeCompare(b.name, 'es')),
    epics: epics.map((key) => ({ key, title: titles.get(key) ?? null })),
    sprints,
  };
}

/**
 * Filtra y pagina los issues ya leídos del proyecto, sin épicas ni subtareas, en el orden en que
 * los entrega Jira.
 */
export function listIssues(input: {
  /** Todo el proyecto: las épicas dan sus títulos y cualquiera puede bloquear. */
  issues: TaskIssue[];
  sprints: TaskSprint[];
  filters: IssueFilters;
  page: number;
  pageSize: number;
}): {
  issues: SprintMapListItem[];
  total: number;
  page: number;
  options: SprintMapListOptions;
  /** Las bloqueadas de todo el proyecto, estén o no en la página. */
  blockedKeys: string[];
  unknownBlocker: boolean;
} {
  const { filters, pageSize } = input;
  const stories = sprintStories(input.issues);
  const { blocked, unknown } = blocking(input.issues, stories);
  const text = fold(filters.q?.trim() ?? '');
  const found = stories.filter((issue) => matches(issue, filters, blocked, text));
  const page = Math.min(input.page, Math.max(1, Math.ceil(found.length / pageSize)));
  return {
    issues: found.slice((page - 1) * pageSize, page * pageSize).map((issue) => ({
      key: issue.key,
      title: issue.summary,
      status: issue.status,
      phase: phaseOf(issue.status),
      points: issue.points,
      assignee: assigneeOf(issue),
      blocked: blocked.has(issue.key),
    })),
    total: found.length,
    page,
    options: options(input.issues, stories, input.sprints),
    blockedKeys: [...blocked].sort(compareKeys),
    unknownBlocker: unknown,
  };
}
