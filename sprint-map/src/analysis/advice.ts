import type {
  SprintMapActions,
  SprintMapAssignee,
  SprintMapBottleneck,
  SprintMapRecommendation,
  SprintMapRisks,
} from '@atalaya/contracts';
import { compareKeys, reachable, type Graph } from './graph.js';

/** Lo que riesgos y acciones necesitan saber de cada nodo. */
export interface AdviceNode {
  key: string;
  external: boolean;
  /** `null` si no se pudo leer (nodo externo). */
  category: 'todo' | 'in_progress' | 'done' | null;
  points: number | null;
  assignee: SprintMapAssignee | null;
}

export interface AdviceInput {
  nodes: AdviceNode[];
  graph: Graph;
  cycles: string[][];
  criticalKeys: string[];
  /** Hay puntos en el sprint: sin ellos nada está «sin estimar». */
  usesPoints: boolean;
  threshold: number;
}

const WORDS = ['una', 'dos', 'tres', 'cuatro', 'cinco', 'seis', 'siete', 'ocho', 'nueve', 'diez'];

function recommendationText(startKey: string | null, unblockKey: string | null, count: number) {
  const parts: string[] = [];
  if (startKey) parts.push(`Empezar ${startKey}.`);
  if (unblockKey) {
    const amount = WORDS[count - 1] ?? String(count);
    const noun = count === 1 ? 'historia' : 'historias';
    parts.push(`Terminar ${unblockKey} destraba ${amount} ${noun} del camino crítico.`);
  }
  return parts.join(' ') || 'No hay historias para empezar ni para destrabar.';
}

export function buildAdvice(input: AdviceInput): {
  blocked: Set<string>;
  risks: SprintMapRisks;
  actions: SprintMapActions;
} {
  const { graph, cycles, criticalKeys, usesPoints, threshold } = input;
  const byKey = new Map(input.nodes.map((node) => [node.key, node]));
  const pending = (key: string) => byKey.get(key)!.category !== 'done';
  const own = input.nodes
    .filter((node) => !node.external && node.category !== 'done')
    .sort((a, b) => compareKeys(a.key, b.key));

  const blockersOf = (key: string) => graph.prev.get(key)!.filter(pending);
  // También los externos se marcan; las listas del panel son solo de las historias del sprint.
  const blocked = new Set(
    input.nodes.map((node) => node.key).filter((key) => pending(key) && blockersOf(key).length > 0),
  );
  const blockedList = own
    .filter((node) => blocked.has(node.key))
    .map((node) => ({ key: node.key, blockedBy: blockersOf(node.key) }));

  // Una historia terminada ya no frena a nadie: la dependencia no la atraviesa.
  const dependents = new Map(
    input.nodes
      .filter((node) => node.category !== 'done')
      .map((node) => [
        node.key,
        reachable(graph.next, node.key, pending).filter((key) => !byKey.get(key)!.external),
      ]),
  );

  const issueBottlenecks: SprintMapBottleneck[] = [...dependents]
    .filter(([, keys]) => keys.length > threshold)
    .sort(([a, x], [b, y]) => y.length - x.length || compareKeys(a, b))
    .map(([key, keys]) => ({ kind: 'issue', key, dependents: keys }));

  const people = new Map<string, { assignee: SprintMapAssignee; waiting: Set<string> }>();
  for (const [key, keys] of dependents) {
    const assignee = byKey.get(key)!.assignee;
    if (!assignee) continue;
    const person = people.get(assignee.id) ?? { assignee, waiting: new Set<string>() };
    people.set(assignee.id, person);
    // Lo que espera de sí misma no la convierte en cuello de botella.
    for (const other of keys) {
      if (byKey.get(other)!.assignee?.id !== assignee.id) person.waiting.add(other);
    }
  }
  const personBottlenecks: SprintMapBottleneck[] = [...people.values()]
    .filter(({ waiting }) => waiting.size > threshold)
    .sort((a, b) => b.waiting.size - a.waiting.size || a.assignee.id.localeCompare(b.assignee.id))
    .map(({ assignee, waiting }) => ({
      kind: 'assignee',
      assignee,
      dependents: [...waiting].sort(compareKeys),
    }));

  const ready = own
    .filter((node) => node.category === 'todo' && !blocked.has(node.key))
    .map((node) => node.key);

  const critical = new Set(criticalKeys);
  const startKey =
    [...ready].sort(
      (a, b) =>
        Number(critical.has(b)) - Number(critical.has(a)) ||
        dependents.get(b)!.length - dependents.get(a)!.length ||
        (byKey.get(b)!.points ?? 0) - (byKey.get(a)!.points ?? 0) ||
        compareKeys(a, b),
    )[0] ?? null;

  const unblock = criticalKeys
    // No se pide terminar algo cuyo estado no se conoce.
    .filter((key) => pending(key) && !blocked.has(key) && byKey.get(key)!.category !== null)
    .map((key) => ({
      key,
      count: reachable(graph.next, key, pending).filter((other) => critical.has(other)).length,
    }))
    .filter((entry) => entry.count > 0)
    .sort((a, b) => b.count - a.count || compareKeys(a.key, b.key))[0];

  const recommendation: SprintMapRecommendation = {
    startKey,
    unblockKey: unblock?.key ?? null,
    unblockCount: unblock?.count ?? 0,
    text: recommendationText(startKey, unblock?.key ?? null, unblock?.count ?? 0),
  };

  return {
    blocked,
    risks: {
      bottlenecks: [...issueBottlenecks, ...personBottlenecks],
      blockedByNotStarted: blockedList.flatMap(({ key, blockedBy }) => {
        const idle = blockedBy.filter((other) => byKey.get(other)!.category === 'todo');
        return idle.length > 0 ? [{ key, blockedBy: idle }] : [];
      }),
      cycles: cycles.filter((keys) => keys.some(pending)),
    },
    actions: {
      blocked: blockedList,
      ready,
      unestimated: usesPoints
        ? own.filter((node) => node.points === null).map((node) => node.key)
        : [],
      unassigned: own.filter((node) => node.assignee === null).map((node) => node.key),
      recommendation,
    },
  };
}
