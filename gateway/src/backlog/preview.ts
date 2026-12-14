import { createHash } from 'node:crypto';
import type {
  BacklogChange,
  ChangeOp,
  PreviewOp,
  PreviewRow,
  RepoConfig,
  TaskIssue,
  TaskIssueChanges,
  TaskLink,
  TaskSprint,
} from '@atalaya/contracts';
import { AppError, type CachedTaskReader } from '@atalaya/core';

/** Un valor de Jira largo se corta en la vista previa; el hash cubre lo que se muestra. */
const MAX_VALUE_CHARS = 2000;
const READ_CONCURRENCY = 5;

/** Nombres que ve el usuario de los campos editables. */
export const FIELD_LABELS: Record<keyof TaskIssueChanges, string> = {
  summary: 'Título',
  description: 'Descripción',
  points: 'Puntos',
  assigneeId: 'Responsable',
  labels: 'Etiquetas',
};

const LINK_LABELS: Record<TaskLink['type'], string> = {
  blocks: 'bloquea a',
  is_blocked_by: 'está bloqueado por',
  relates: 'se relaciona con',
  duplicates: 'duplica a',
  is_duplicated_by: 'es duplicado por',
};

export const BACKLOG = 'Backlog';

export interface PreviewBody {
  ops: PreviewOp[];
  hasConflicts: boolean;
  previewHash: string;
}

/** El estado de Jira de lo que tocan las operaciones, leído sin caché. */
export interface JiraState {
  issues: Map<string, TaskIssue | null>;
  /** Sprints no cerrados por id; solo si alguna operación mueve issues. */
  sprints: Map<string, TaskSprint> | null;
  /** Nombres por id de cuenta, para no mostrar ids; solo si se asigna a alguien. */
  people?: Map<string, string>;
}

/** Lo que escribe el lector de Jira en lugar de un contenido que no soporta (adf.ts de core). */
const UNSUPPORTED_TEXT = '[contenido no soportado]';

const clip = (text: string) =>
  text.length > MAX_VALUE_CHARS ? `${text.slice(0, MAX_VALUE_CHARS)}…` : text;
const quoted = (text: string) => `«${text.length > 80 ? `${text.slice(0, 80)}…` : text}»`;
const normText = (text: string | null) => (text ?? '').replace(/\r\n/g, '\n').trim();
const sameSet = (a: string[], b: string[]) =>
  a.length === b.length && [...a].sort().join('\u0000') === [...b].sort().join('\u0000');

/** Claves de issue que toca una operación (las de los vínculos incluyen el otro extremo). */
export function keysOf(op: ChangeOp): string[] {
  switch (op.type) {
    case 'create_issue':
      return op.draft.parentKey ? [op.draft.parentKey] : [];
    case 'update_fields':
    case 'transition':
      return [op.key];
    case 'add_link':
    case 'remove_link':
      return [op.key, op.link.key];
    case 'move_to_sprint':
    case 'move_to_backlog':
      return op.keys;
  }
}

/** Lo que cambia en Jira se lee sin caché; si Jira no responde, no se muestra un dato viejo. */
async function fresh<T>(read: Promise<{ data: T; stale: boolean }>): Promise<T> {
  const result = await read;
  if (result.stale) {
    throw new AppError(
      'JIRA_UNAVAILABLE',
      'No se pudo conectar con Jira para leer los valores actuales. Reintente más tarde.',
      502,
    );
  }
  return result.data;
}

export async function readJiraState(
  ops: ChangeOp[],
  config: RepoConfig,
  reader: CachedTaskReader,
): Promise<JiraState> {
  const keys = [...new Set(ops.flatMap(keysOf))];
  const issues = new Map<string, TaskIssue | null>();
  const queue = [...keys];
  const worker = async () => {
    for (let key = queue.shift(); key !== undefined; key = queue.shift()) {
      try {
        issues.set(key, await fresh(reader.getIssue(config, key, { refresh: true })));
      } catch (error) {
        if (error instanceof AppError && error.code === 'JIRA_ISSUE_NOT_FOUND') {
          issues.set(key, null);
        } else {
          throw error;
        }
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(READ_CONCURRENCY, keys.length) }, worker));
  const moves = ops.some(
    (op) =>
      op.type === 'move_to_sprint' ||
      op.type === 'move_to_backlog' ||
      (op.type === 'create_issue' && op.sprintId !== undefined),
  );
  let sprints: JiraState['sprints'] = null;
  if (moves) {
    const list = await fresh(reader.listSprints(config, { refresh: true }));
    sprints = new Map(list.filter((s) => s.state !== 'closed').map((s) => [s.id, s]));
  }
  return { issues, sprints, people: await readPeople(ops, config, reader) };
}

/** Sin la lista (p. ej. sin permiso) la vista previa muestra el id: no es motivo para no verla. */
async function readPeople(
  ops: ChangeOp[],
  config: RepoConfig,
  reader: CachedTaskReader,
): Promise<Map<string, string>> {
  const assigns = ops.some(
    (op) =>
      (op.type === 'create_issue' && op.draft.assigneeId) ||
      (op.type === 'update_fields' && op.after.assigneeId),
  );
  if (!assigns) return new Map();
  try {
    const { data } = await reader.listAssignableUsers(config);
    return new Map(data.map((person) => [person.id, person.name]));
  } catch (error) {
    if (!(error instanceof AppError)) throw error;
    return new Map();
  }
}

/** Sprint abierto en el que está el issue; `null` si está en el backlog. */
export function placementOf(issue: TaskIssue, state: JiraState): string | null {
  return issue.sprintIds.find((id) => state.sprints?.has(id)) ?? null;
}

function sprintName(id: string | null, state: JiraState): string {
  if (id === null) return BACKLOG;
  return state.sprints?.get(id)?.name ?? `Sprint ${id}`;
}

/** Valor actual del campo, en la forma que se compara con el `before`. */
function currentValue(issue: TaskIssue, field: keyof TaskIssueChanges): unknown {
  return field === 'assigneeId' ? (issue.assignee?.id ?? null) : issue[field];
}

function sameValue(field: keyof TaskIssueChanges, current: unknown, expected: unknown): boolean {
  if (field === 'labels') return sameSet(current as string[], (expected as string[]) ?? []);
  if (field === 'description' || field === 'summary') {
    return normText(current as string | null) === normText(expected as string | null);
  }
  return current === expected;
}

/** Campos de `expected` cuyo valor actual en Jira es otro (con los nombres que ve el usuario). */
export function driftedFields(issue: TaskIssue, expected: TaskIssueChanges): string[] {
  return (Object.keys(expected) as (keyof TaskIssueChanges)[])
    .filter((field) => !sameValue(field, currentValue(issue, field), expected[field]))
    .map((field) => FIELD_LABELS[field]);
}

function show(
  field: keyof TaskIssueChanges,
  value: unknown,
  state: JiraState,
  issue?: TaskIssue,
): string | null {
  if (value === null || value === undefined) return null;
  if (field === 'labels') return (value as string[]).length ? (value as string[]).join(', ') : null;
  if (field === 'assigneeId') {
    const id = String(value);
    const current = issue?.assignee?.id === id ? issue.assignee.name : undefined;
    const name = current || state.people?.get(id);
    return name ? `${name} (${id})` : id;
  }
  return clip(String(value));
}

export const hasLink = (issue: TaskIssue, link: TaskLink) =>
  issue.links.some((found) => found.type === link.type && found.key === link.key);

const linkText = (key: string, link: TaskLink) => `${key} ${LINK_LABELS[link.type]} ${link.key}`;

/** Filas y conflictos de una operación frente al estado actual de Jira. */
function describe(op: ChangeOp, index: number, state: JiraState): PreviewOp {
  const base = { index, type: op.type, keys: [...new Set(keysOf(op))] };
  const missing = (key: string) => state.issues.get(key) === null;
  const conflict = (issueKeys: string[], fields: string[]) =>
    issueKeys.some(missing) ? ['Issue inexistente en Jira', ...fields] : fields;

  switch (op.type) {
    case 'create_issue': {
      const { draft } = op;
      const rows: PreviewRow[] = [
        { label: 'Tipo', before: null, after: draft.type },
        { label: FIELD_LABELS.summary, before: null, after: clip(draft.summary) },
      ];
      for (const field of ['description', 'points', 'assigneeId', 'labels'] as const) {
        const value = draft[field];
        const text = show(field, value, state);
        if (text !== null) rows.push({ label: FIELD_LABELS[field], before: null, after: text });
      }
      if (draft.parentKey) rows.push({ label: 'Padre', before: null, after: draft.parentKey });
      const parentMissing = draft.parentKey ? missing(draft.parentKey) : false;
      const conflictFields = parentMissing ? ['Padre inexistente en Jira'] : [];
      if (op.sprintId) {
        rows.push({ label: 'Sprint', before: null, after: sprintName(op.sprintId, state) });
        if (!state.sprints?.has(op.sprintId)) conflictFields.push('El sprint ya no está abierto');
      }
      return {
        ...base,
        title: `Crear ${draft.type} ${quoted(draft.summary)}`,
        rows,
        conflictFields,
      };
    }
    case 'update_fields': {
      const issue = state.issues.get(op.key) ?? undefined;
      const conflicts = issue ? driftedFields(issue, op.before) : [];
      // Lo que la lectura no soporta (menciones, paneles, medios…) llega como un marcador: escribir
      // la descripción lo dejaría en Jira como texto y se perdería el contenido real.
      const locked = issue?.descriptionLocked || issue?.description?.includes(UNSUPPORTED_TEXT);
      if ('description' in op.after && locked) {
        conflicts.push('Descripción con contenido no soportado');
      }
      const rows = (Object.keys(op.after) as (keyof TaskIssueChanges)[]).map(
        (field): PreviewRow => ({
          label: FIELD_LABELS[field],
          before: show(field, issue ? currentValue(issue, field) : null, state, issue),
          after: show(field, op.after[field], state, issue),
        }),
      );
      return {
        ...base,
        title: `Editar ${op.key}`,
        rows,
        conflictFields: conflict([op.key], conflicts),
      };
    }
    case 'add_link':
    case 'remove_link': {
      const issue = state.issues.get(op.key) ?? undefined;
      const exists = issue ? hasLink(issue, op.link) : false;
      const adding = op.type === 'add_link';
      const text = linkText(op.key, op.link);
      // Agregar uno que ya existe, o quitar uno que ya no está, no coincide con lo propuesto.
      const stale = issue ? (adding ? exists : !exists) : false;
      return {
        ...base,
        title: `${adding ? 'Vincular' : 'Quitar vínculo de'} ${op.key}`,
        rows: [{ label: 'Vínculo', before: adding ? null : text, after: adding ? text : null }],
        conflictFields: conflict(
          [op.key, op.link.key],
          stale ? [adding ? 'El vínculo ya existe' : 'El vínculo ya no existe'] : [],
        ),
      };
    }
    case 'move_to_sprint':
    case 'move_to_backlog': {
      const target = op.type === 'move_to_sprint' ? op.sprintId : null;
      const rows: PreviewRow[] = [];
      const conflicts: string[] = [];
      for (const placement of op.before) {
        const issue = state.issues.get(placement.key);
        const current = issue ? placementOf(issue, state) : null;
        if (issue && current !== placement.sprintId) conflicts.push(`Sprint de ${placement.key}`);
        rows.push({
          label: placement.key,
          before: issue ? sprintName(current, state) : null,
          after: sprintName(target, state),
        });
      }
      const title =
        op.type === 'move_to_sprint'
          ? `Mover ${op.keys.length} issue(s) a ${sprintName(op.sprintId, state)}`
          : `Mover ${op.keys.length} issue(s) al backlog`;
      return { ...base, title, rows, conflictFields: conflict(op.keys, conflicts) };
    }
    case 'transition': {
      const issue = state.issues.get(op.key) ?? undefined;
      const stale = issue && issue.status.name.toLowerCase() !== op.before.toLowerCase();
      return {
        ...base,
        title: `Cambiar el estado de ${op.key}`,
        rows: [{ label: 'Estado', before: issue?.status.name ?? null, after: clip(op.after) }],
        conflictFields: conflict([op.key], stale ? ['Estado'] : []),
      };
    }
  }
}

function stableJson(value: unknown): string {
  return JSON.stringify(value, (_key, item: unknown) =>
    item && typeof item === 'object' && !Array.isArray(item)
      ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => a.localeCompare(b)))
      : item,
  );
}

/** Arma la vista previa de un cambio con el estado actual de Jira. */
export function buildPreview(change: BacklogChange, state: JiraState): PreviewBody {
  const ops = change.ops.map((op, index) => describe(op, index, state));
  const previewHash = createHash('sha256')
    .update(stableJson({ id: change.id, ops }))
    .digest('hex');
  return { ops, hasConflicts: ops.some((op) => op.conflictFields.length > 0), previewHash };
}
