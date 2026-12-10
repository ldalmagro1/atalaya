import type { SprintMap, SprintMapNode } from '@atalaya/contracts';

/** Las listas del panel «Qué hacer ahora». */
export type ActionList = 'blocked' | 'ready' | 'unestimated' | 'unassigned';

/** Qué se resalta en el mapa: la cadena de una historia o las de una lista. */
export type Focus = { kind: 'story'; key: string } | { kind: 'list'; list: ActionList };

export function actionKeys(actions: SprintMap['actions'], list: ActionList): string[] {
  switch (list) {
    case 'blocked':
      return actions.blocked.map((entry) => entry.key);
    case 'ready':
      return actions.ready;
    case 'unestimated':
      return actions.unestimated;
    case 'unassigned':
      return actions.unassigned;
  }
}

/** La historia, lo que la bloquea y lo que espera por ella. */
export const chainOf = (node: SprintMapNode): Set<string> =>
  new Set([node.key, ...node.chain.blockedBy, ...node.chain.blocking]);

/** Las claves resaltadas; `null` si no hay nada que resaltar (todo se ve normal). */
export function highlighted(map: SprintMap, focus: Focus | null): Set<string> | null {
  if (focus === null) return null;
  if (focus.kind === 'list') return new Set(actionKeys(map.actions, focus.list));
  const node = map.nodes.find((candidate) => candidate.key === focus.key);
  return node ? chainOf(node) : null;
}
