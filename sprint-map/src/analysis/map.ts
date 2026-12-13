import type {
  SprintMap,
  SprintMapEdge,
  SprintMapNode,
  SprintMapRef,
  TaskIssue,
  TaskSprint,
  TaskStatus,
} from '@atalaya/contracts';
import { buildAdvice } from './advice.js';
import { criticalPath } from './critical-path.js';
import { buildGraph, compareKeys, condense, reachable, type Edge } from './graph.js';
import { assignLayers, orderLayers } from './layers.js';
import { buildHeader, initials, phaseOf } from './progress.js';

export type MapAnalysis = Omit<SprintMap, 'readAt' | 'stale'>;

/** Hay un bloqueo del que no se sabe si terminó: se lo cuenta como pendiente. */
export const WARNING_BLOCKER_STATUS_UNKNOWN = 'BLOCKER_STATUS_UNKNOWN';

export interface MapInput {
  sprint: TaskSprint;
  /** Todo lo que Jira devuelve del sprint; épicas y subtareas no son nodos. */
  issues: TaskIssue[];
  /** Issues de fuera del sprint y épicas que se pudieron leer, por clave. */
  related: Map<string, TaskIssue>;
  threshold: number;
  now: Date;
}

export function sprintStories(issues: TaskIssue[]): TaskIssue[] {
  return issues.filter((issue) => issue.type !== 'epic' && issue.type !== 'subtask');
}

/** Lo que los vínculos dicen del estado de otros issues, aunque no se puedan leer. */
export function linkStatuses(issues: TaskIssue[]): Map<string, TaskStatus> {
  return new Map(
    issues.flatMap((issue) =>
      issue.links.flatMap((link) => (link.status ? [[link.key, link.status] as const] : [])),
    ),
  );
}

export function toRef(
  key: string,
  issue: TaskIssue | undefined,
  linked?: TaskStatus,
): SprintMapRef {
  return {
    key,
    title: issue?.summary ?? null,
    url: issue?.url ?? null,
    status: issue?.status ?? linked ?? null,
  };
}

/** Bloqueos que se ven desde las historias del sprint, hacia dentro o hacia fuera. */
export function blockEdges(stories: TaskIssue[]): Edge[] {
  const edges = new Map<string, Edge>();
  for (const issue of stories) {
    for (const link of issue.links) {
      if (link.type !== 'blocks' && link.type !== 'is_blocked_by') continue;
      const edge: Edge = link.type === 'blocks' ? [issue.key, link.key] : [link.key, issue.key];
      if (edge[0] !== edge[1]) edges.set(edge.join('>'), edge);
    }
  }
  return [...edges.values()];
}

/**
 * De fuera del sprint solo se dibuja lo que frena: algo sin terminar (o de estado desconocido) que
 * bloquea a una historia sin terminar. Lo ya terminado y lo que espera por el sprint quedan afuera.
 */
export function holdingBlockers(
  edges: Edge[],
  inside: ReadonlySet<string>,
  statusOf: (key: string) => TaskStatus | undefined,
): Set<string> {
  const pending = (key: string) => statusOf(key)?.category !== 'done';
  return new Set(
    edges
      .filter(([from, to]) => !inside.has(from) && inside.has(to) && pending(from) && pending(to))
      .map(([from]) => from),
  );
}

function drawnBlocks(
  edges: Edge[],
  inside: Map<string, TaskIssue>,
  statusOf: (key: string) => TaskStatus | undefined,
): Edge[] {
  const holding = holdingBlockers(edges, new Set(inside.keys()), statusOf);
  const drawn = (key: string) => inside.has(key) || holding.has(key);
  return edges.filter(([from, to]) => drawn(from) && drawn(to));
}

/** «Relacionada con» solo se dibuja entre historias del sprint, una vez por par. */
function relatedEdges(stories: TaskIssue[]): Edge[] {
  const inside = new Set(stories.map((issue) => issue.key));
  const edges = new Map<string, Edge>();
  for (const issue of stories) {
    for (const link of issue.links) {
      if (link.type !== 'relates' || !inside.has(link.key) || link.key === issue.key) continue;
      const [from, to] = [issue.key, link.key].sort(compareKeys) as [string, string];
      edges.set(`${from}>${to}`, [from, to]);
    }
  }
  return [...edges.values()];
}

export function analyzeSprint(input: MapInput): MapAnalysis {
  const { sprint, related, threshold, now } = input;
  const stories = sprintStories(input.issues);
  const inside = new Map(stories.map((issue) => [issue.key, issue]));
  const issueOf = (key: string) => inside.get(key) ?? related.get(key);
  const linked = linkStatuses(stories);
  const statusOf = (key: string) => issueOf(key)?.status ?? linked.get(key);
  const blocks = drawnBlocks(blockEdges(stories), inside, statusOf);
  const keys = [...new Set([...inside.keys(), ...blocks.flat()])];

  const graph = buildGraph(keys, blocks);
  const condensed = condense(graph);
  const layers = orderLayers(assignLayers(condensed), graph);
  const cycles = condensed.members.filter((members) => members.length > 1);
  const header = buildHeader(sprint, stories, now);

  const weight = (key: string) => (header.unit === 'points' ? (issueOf(key)?.points ?? 0) : 1);
  const path = criticalPath({
    condensed,
    weight,
    done: (key) => statusOf(key)?.category === 'done',
  });

  const base = graph.keys.map((key) => {
    const issue = issueOf(key);
    const assignee = issue?.assignee
      ? { ...issue.assignee, initials: initials(issue.assignee.name) }
      : null;
    return {
      ...toRef(key, issue, linked.get(key)),
      external: !inside.has(key),
      category: statusOf(key)?.category ?? null,
      points: issue?.points ?? null,
      assignee,
    };
  });
  const { blocked, risks, actions } = buildAdvice({
    nodes: base,
    graph,
    cycles,
    criticalKeys: path?.keys ?? [],
    usesPoints: header.unit === 'points',
    threshold,
  });

  const nodes: SprintMapNode[] = base.map((node) => {
    const { key, external, points, assignee, title, url, status } = node;
    const epicKey = issueOf(key)?.epicKey;
    const layer = layers.findIndex((members) => members.includes(key));
    const cycle = cycles.findIndex((members) => members.includes(key));
    return {
      key,
      title,
      url,
      status,
      external,
      phase: status ? phaseOf(status) : null,
      points,
      assignee,
      epic: epicKey ? toRef(epicKey, related.get(epicKey)) : null,
      blocked: blocked.has(key),
      layer,
      order: layers[layer]!.indexOf(key),
      cycle: cycle === -1 ? null : cycle,
      chain: { blockedBy: reachable(graph.prev, key), blocking: reachable(graph.next, key) },
    };
  });

  /** Es crítica la arista entre dos eslabones seguidos del camino. */
  const isCritical = ([from, to]: Edge) => {
    if (!path) return false;
    const a = path.components.indexOf(condensed.componentOf.get(from)!);
    const b = path.components.indexOf(condensed.componentOf.get(to)!);
    return a !== -1 && b === a + 1;
  };
  const edges: SprintMapEdge[] = [
    ...blocks.map((edge) => ({
      from: edge[0],
      to: edge[1],
      type: 'blocks' as const,
      critical: isCritical(edge),
    })),
    ...relatedEdges(stories).map(([from, to]) => ({
      from,
      to,
      type: 'relates' as const,
      critical: false,
    })),
  ].sort((a, b) => compareKeys(a.from, b.from) || compareKeys(a.to, b.to));

  const unknown = blocks.some(([from]) => !statusOf(from));

  return {
    warnings: unknown ? [WARNING_BLOCKER_STATUS_UNKNOWN] : [],
    header,
    nodes,
    edges,
    layers,
    cycles,
    criticalPath: path ? { keys: path.keys, total: path.total, unit: header.unit } : null,
    risks,
    actions,
  };
}
