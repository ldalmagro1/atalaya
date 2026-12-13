import type {
  Cached,
  RepoConfig,
  SprintMap,
  SprintMapIssueDetail,
  SprintMapIssueList,
  SprintMapSprintsResponse,
  TaskIssue,
  TaskReadOptions,
  TaskSprint,
} from '@atalaya/contracts';
import { SPRINT_MAP_PAGE_SIZE } from '@atalaya/contracts';
import { AppError, type CachedTaskReader } from '@atalaya/core';
import { listIssues, type IssueFilters } from './analysis/issue-list.js';
import {
  analyzeSprint,
  blockEdges,
  holdingBlockers,
  linkStatuses,
  sprintStories,
  toRef,
  WARNING_BLOCKER_STATUS_UNKNOWN,
  type MapAnalysis,
} from './analysis/map.js';
import { compareKeys } from './analysis/graph.js';

const KEYS_PER_SEARCH = 100;

/** Alguna clave nombrada por el sprint no se pudo leer: queda sin título. */
export const WARNING_ISSUES_NOT_READABLE = 'ISSUES_NOT_READABLE';

/** De cuándo es el conjunto: la lectura más vieja, y si alguna salió de la caché sin Jira. */
function freshness(reads: Cached<unknown>[]): { readAt: string; stale: boolean } {
  return {
    readAt: reads.map((read) => read.cachedAt).sort()[0]!,
    stale: reads.some((read) => read.stale),
  };
}

/**
 * Issues sueltos por clave (bloqueos de otro sprint, épicas, vínculos). La búsqueda solo alcanza
 * al proyecto vinculado. Jira rechaza la búsqueda entera si una clave no se puede ver: se parte en
 * mitades hasta aislarla, para que las demás no se queden sin datos.
 */
async function readByKeys(
  reader: CachedTaskReader,
  config: RepoConfig,
  keys: string[],
  read: TaskReadOptions,
): Promise<{ issues: Map<string, TaskIssue>; reads: Cached<unknown>[]; unreadable: boolean }> {
  const prefix = `${config.jira?.projectKey}-`;
  const own = [...new Set(keys)].filter((key) => key.startsWith(prefix)).sort(compareKeys);
  const issues = new Map<string, TaskIssue>();
  const reads: Cached<unknown>[] = [];
  let unreadable = false;

  async function search(batch: string[]): Promise<void> {
    try {
      const found = await reader.searchIssues(config, { scope: 'keys', keys: batch }, read);
      reads.push(found);
      for (const issue of found.data.issues) issues.set(issue.key, issue);
    } catch (error) {
      if (!(error instanceof AppError) || error.code !== 'JIRA_QUERY_INVALID') throw error;
      if (batch.length === 1) {
        unreadable = true;
        return;
      }
      const half = Math.ceil(batch.length / 2);
      await search(batch.slice(0, half));
      await search(batch.slice(half));
    }
  }

  for (let from = 0; from < own.length; from += KEYS_PER_SEARCH) {
    await search(own.slice(from, from + KEYS_PER_SEARCH));
  }
  return { issues, reads, unreadable };
}

export async function readSprints(
  reader: CachedTaskReader,
  config: RepoConfig,
  read: TaskReadOptions,
): Promise<SprintMapSprintsResponse> {
  const sprints = await reader.listSprints(config, read);
  return { sprints: sprints.data, ...freshness([sprints]) };
}

/** Los sprints del tablero; un tablero mal configurado no impide ver los issues. */
async function boardSprints(
  reader: CachedTaskReader,
  config: RepoConfig,
  read: TaskReadOptions,
): Promise<Cached<TaskSprint[]> | null> {
  if (!config.jira?.boardId) return null;
  try {
    return await reader.listSprints(config, read);
  } catch (error) {
    if (error instanceof AppError && error.code.startsWith('JIRA_BOARD_')) return null;
    throw error;
  }
}

/**
 * El listado: el proyecto entero se lee una vez (queda en la caché) y los filtros y las páginas se
 * resuelven sobre eso, sin volver a pedir a Jira.
 */
export async function readIssueList(
  reader: CachedTaskReader,
  config: RepoConfig,
  options: { filters: IssueFilters; page: number; read: TaskReadOptions },
): Promise<SprintMapIssueList> {
  const { filters, page, read } = options;
  const search = await reader.searchIssues(config, { scope: 'project' }, read);
  const sprints = await boardSprints(reader, config, read);
  const { unknownBlocker, ...list } = listIssues({
    issues: search.data.issues,
    sprints: sprints?.data ?? [],
    filters,
    page,
    pageSize: SPRINT_MAP_PAGE_SIZE,
  });
  return {
    ...list,
    pageSize: SPRINT_MAP_PAGE_SIZE,
    warnings: [
      ...(search.data.warnings ?? []),
      ...(unknownBlocker ? [WARNING_BLOCKER_STATUS_UNKNOWN] : []),
    ],
    ...freshness(sprints ? [search, sprints] : [search]),
  };
}

export function findSprint(sprints: TaskSprint[], wanted: string): TaskSprint {
  const sprint =
    wanted === 'active'
      ? sprints.find((candidate) => candidate.state === 'active')
      : sprints.find((candidate) => candidate.id === wanted);
  if (sprint) return sprint;
  throw new AppError(
    'SPRINT_NOT_FOUND',
    wanted === 'active'
      ? 'El tablero no tiene un sprint activo: elija otro sprint.'
      : `El sprint ${wanted} no está en el tablero configurado.`,
    404,
  );
}

interface SprintRead {
  sprint: TaskSprint;
  issues: TaskIssue[];
  related: Map<string, TaskIssue>;
  warnings: string[];
  reads: Cached<unknown>[];
}

/** Lo que Jira tiene del sprint: sus issues, los bloqueos de fuera que frenan y las épicas. */
async function readSprint(
  reader: CachedTaskReader,
  config: RepoConfig,
  wanted: string,
  read: TaskReadOptions,
): Promise<SprintRead> {
  const sprints = await reader.listSprints(config, read);
  const sprint = findSprint(sprints.data, wanted);
  const search = await reader.searchIssues(config, { scope: 'sprint', sprintId: sprint.id }, read);

  const stories = sprintStories(search.data.issues);
  const inside = new Map(stories.map((issue) => [issue.key, issue.status]));
  const linked = linkStatuses(stories);
  // Solo lo que puede llegar a dibujarse: el resto no se pide ni genera avisos.
  const outside = holdingBlockers(
    blockEdges(stories),
    new Set(inside.keys()),
    (key) => inside.get(key) ?? linked.get(key),
  );
  const external = await readByKeys(reader, config, [...outside], read);
  const epicKeys = [...stories, ...external.issues.values()].flatMap(
    (issue) => issue.epicKey ?? [],
  );
  const epics = await readByKeys(reader, config, epicKeys, read);
  return {
    sprint,
    issues: search.data.issues,
    related: new Map([...external.issues, ...epics.issues]),
    warnings: [
      ...(search.data.warnings ?? []),
      ...(external.unreadable || epics.unreadable ? [WARNING_ISSUES_NOT_READABLE] : []),
    ],
    reads: [sprints, search, ...external.reads, ...epics.reads],
  };
}

function toMap(data: SprintRead, threshold: number, now: Date): SprintMap {
  const analysis = analyzeSprint({
    sprint: data.sprint,
    issues: data.issues,
    related: data.related,
    threshold,
    now,
  });
  return {
    ...analysis,
    warnings: [...data.warnings, ...analysis.warnings],
    ...freshness(data.reads),
  };
}

export interface SprintReadOptions {
  sprint: string;
  threshold: number;
  now: Date;
  read: TaskReadOptions;
}

export async function readMap(
  reader: CachedTaskReader,
  config: RepoConfig,
  options: SprintReadOptions,
): Promise<SprintMap> {
  const data = await readSprint(reader, config, options.sprint, options.read);
  return toMap(data, options.threshold, options.now);
}

/**
 * El mapa (para la instantánea) y el contenido del sprint (ATAL-80): el mismo cálculo, pero como si
 * ninguna historia hubiera empezado, para que el resumen dependa de qué hay en el sprint y no de
 * su avance. De fuera solo entra lo que el mapa dibuja.
 */
export async function readSprintContent(
  reader: CachedTaskReader,
  config: RepoConfig,
  options: SprintReadOptions,
): Promise<{ map: SprintMap; content: MapAnalysis }> {
  const data = await readSprint(reader, config, options.sprint, options.read);
  const map = toMap(data, options.threshold, options.now);
  const drawn = new Set(map.nodes.map((node) => node.key));
  const content = analyzeSprint({
    sprint: data.sprint,
    issues: data.issues.map((issue) => withoutProgress(issue, drawn)),
    related: new Map([...data.related].map(([key, issue]) => [key, withoutProgress(issue, drawn)])),
    threshold: options.threshold,
    now: options.now,
  });
  return { map, content };
}

const NOT_STARTED = { name: 'Pendiente', category: 'todo' } as const;

/** Sin estado ni fecha de cierre, y sin bloqueos hacia lo que el mapa no dibuja. */
function withoutProgress(issue: TaskIssue, drawn: ReadonlySet<string>): TaskIssue {
  return {
    ...issue,
    status: NOT_STARTED,
    resolvedAt: null,
    links: issue.links
      .filter(
        (link) => (link.type !== 'blocks' && link.type !== 'is_blocked_by') || drawn.has(link.key),
      )
      .map((link) => {
        const copy = { ...link };
        delete copy.status;
        return copy;
      }),
  };
}

/** El sprint que se muestra de un issue: el activo en que esté o, si no, el último. */
async function sprintOf(
  reader: CachedTaskReader,
  config: RepoConfig,
  issue: TaskIssue,
  read: TaskReadOptions,
): Promise<SprintMapIssueDetail['sprint']> {
  if (issue.sprintIds.length === 0) return null;
  const sprints = (await boardSprints(reader, config, read))?.data ?? [];
  const mine = sprints.filter((sprint) => issue.sprintIds.includes(sprint.id));
  const chosen = mine.find((sprint) => sprint.state === 'active') ?? mine.at(-1);
  return chosen ? { id: chosen.id, name: chosen.name } : null;
}

export async function readIssueDetail(
  reader: CachedTaskReader,
  config: RepoConfig,
  key: string,
  read: TaskReadOptions,
): Promise<SprintMapIssueDetail> {
  const found = await reader.getIssue(config, key, read);
  const issue = found.data;
  const linked = (type: 'blocks' | 'is_blocked_by') =>
    [...new Set(issue.links.filter((link) => link.type === type).map((link) => link.key))].sort(
      compareKeys,
    );
  const blockedBy = linked('is_blocked_by');
  const blocking = linked('blocks');
  const others = await readByKeys(
    reader,
    config,
    [...blockedBy, ...blocking, ...(issue.epicKey ? [issue.epicKey] : [])],
    read,
  );
  const statuses = linkStatuses([issue]);
  const ref = (other: string) => toRef(other, others.issues.get(other), statuses.get(other));
  return {
    issue,
    epic: issue.epicKey ? ref(issue.epicKey) : null,
    sprint: await sprintOf(reader, config, issue, read),
    blockedBy: blockedBy.map(ref),
    blocking: blocking.map(ref),
    ...freshness([found, ...others.reads]),
  };
}
