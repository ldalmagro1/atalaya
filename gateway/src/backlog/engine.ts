import {
  CREATED_NOT_MOVED,
  type BacklogChange,
  ChangeConflict,
  ChangeOp,
  ChangePreview,
  ChangeSetInput,
  ChangeStatus,
  OpResult,
  Repo,
  RepoConfig,
} from '@atalaya/contracts';
import {
  AppError,
  IssueCreatedError,
  type CachedTaskReader,
  type TaskProvider,
} from '@atalaya/core';
import { repoNotFound } from '../routes/repos.js';
import {
  buildPreview,
  driftedFields,
  hasLink,
  keysOf,
  placementOf,
  readJiraState,
} from './preview.js';
import type { BacklogChangeStore, ChangeOutcome } from './store.js';

const ISSUE_KEY = /^[A-Z][A-Z0-9_]*-[1-9]\d{0,9}$/;
const SPRINT_ID = /^[1-9]\d{0,17}$/;

/** Lo de Jira que usa el motor: lecturas con caché y escrituras. `null` sin credenciales. */
export interface BacklogJira {
  reader: CachedTaskReader;
  tasks: TaskProvider;
}

export interface BacklogEngineOptions {
  store: BacklogChangeStore;
  repos: { get(id: number): Repo | null };
  /** Como función cuando las credenciales cambian con el gateway andando (ATAL-96). */
  jira: BacklogJira | null | (() => BacklogJira | null);
  now?: () => Date;
}

export interface BacklogEngine {
  /** Valida y registra un cambio propuesto por una herramienta (queda pendiente). */
  register(input: ChangeSetInput): BacklogChange;
  preview(id: number): Promise<ChangePreview>;
  apply(id: number, previewHash: string): Promise<BacklogChange>;
  undo(id: number): Promise<BacklogChange>;
  /** Descarta un cambio pendiente sin tocar Jira: es solo local y no exige la escritura. */
  discard(id: number): Promise<BacklogChange>;
}

const conflict = (message: string, code: string) => new AppError(code, message, 409);

function failureOf(error: unknown): Pick<OpResult, 'code' | 'message'> {
  if (error instanceof AppError) return { code: error.code, message: error.message.slice(0, 500) };
  return { code: 'INTERNAL_ERROR', message: 'Error interno.' };
}

/**
 * El issue ya existe: si no se puede mover, se informa sin darlo por fallado, para no crearlo dos
 * veces al reintentar.
 */
async function moveCreated(
  config: RepoConfig,
  tasks: TaskProvider,
  sprintId: string,
  key: string,
): Promise<Partial<OpResult>> {
  try {
    await tasks.moveIssuesToSprint(config, sprintId, [key]);
    return {};
  } catch (error) {
    return {
      code: CREATED_NOT_MOVED,
      message: notMoved(key, failureOf(error).message ?? ''),
    };
  }
}

const notMoved = (key: string, reason: string) =>
  `${key} se creó, pero no se pudo mover al sprint: revíselo en Jira. ${reason}`.slice(0, 500);

/** Qué hacer para aplicar una operación; devuelve lo que se guarda además del estado. */
async function execute(
  op: ChangeOp,
  config: RepoConfig,
  tasks: TaskProvider,
): Promise<Partial<OpResult>> {
  switch (op.type) {
    case 'create_issue': {
      const issue = await tasks.createIssue(config, op.draft);
      const created = { createdKey: issue.key, createdUrl: issue.url };
      if (!op.sprintId) return created;
      return { ...created, ...(await moveCreated(config, tasks, op.sprintId, issue.key)) };
    }
    case 'update_fields':
      await tasks.updateIssue(config, op.key, op.after);
      return {};
    case 'add_link':
      await tasks.createLink(config, op.key, op.link);
      return {};
    case 'remove_link':
      await tasks.deleteLink(config, op.key, op.link);
      return {};
    case 'move_to_sprint':
      await tasks.moveIssuesToSprint(config, op.sprintId, op.keys);
      return {};
    case 'move_to_backlog':
      await tasks.moveIssuesToBacklog(config, op.keys);
      return {};
    case 'transition':
      await tasks.transitionIssue(config, op.key, op.after);
      return {};
  }
}

/** Agrupa las claves por el sprint en el que estaban (`null`: backlog). */
function bySprint(
  before: { key: string; sprintId: string | null }[],
): Map<string | null, string[]> {
  const groups = new Map<string | null, string[]>();
  for (const { key, sprintId } of before)
    groups.set(sprintId, [...(groups.get(sprintId) ?? []), key]);
  return groups;
}

/**
 * Deshace una operación aplicada. Antes de revertir una edición o una transición comprueba que el
 * issue siga como lo dejó el cambio: si alguien lo tocó después, no se pisa.
 */
async function revert(op: ChangeOp, config: RepoConfig, jira: BacklogJira): Promise<void> {
  const { tasks } = jira;
  /** El issue como está ahora, leído sin caché justo antes de revertir. */
  const current = async (key: string) => {
    const issue = (await readJiraState([op], config, jira.reader)).issues.get(key);
    if (!issue) throw conflict(`El issue ${key} ya no existe en Jira.`, 'CONFLICT');
    return issue;
  };
  switch (op.type) {
    case 'create_issue':
      return;
    case 'update_fields': {
      const drifted = driftedFields(await current(op.key), op.after);
      if (drifted.length > 0) {
        throw conflict(
          `${op.key} cambió en Jira después de aplicar (${drifted.join(', ')}): no se deshace para no pisarlo.`,
          'CONFLICT',
        );
      }
      await tasks.updateIssue(config, op.key, op.before);
      return;
    }
    case 'add_link':
    case 'remove_link': {
      // Deshacer agregar quita el vínculo, y deshacer quitar lo vuelve a crear: solo si sigue como
      // lo dejó la operación (si alguien ya lo quitó o lo puso, no hay nada que pisar).
      const adding = op.type === 'add_link';
      const exists = hasLink(await current(op.key), op.link);
      if (exists !== adding) {
        throw conflict(
          `El vínculo de ${op.key} con ${op.link.key} ${adding ? 'ya no existe' : 'ya existe'} en Jira: no se deshace para no pisarlo.`,
          'CONFLICT',
        );
      }
      if (adding) await tasks.deleteLink(config, op.key, op.link);
      else await tasks.createLink(config, op.key, op.link);
      return;
    }
    case 'move_to_sprint':
    case 'move_to_backlog': {
      const state = await readJiraState([op], config, jira.reader);
      const destination = op.type === 'move_to_sprint' ? op.sprintId : null;
      const moved: string[] = [];
      for (const { key, sprintId } of op.before) {
        const issue = state.issues.get(key);
        if (!issue) throw conflict(`El issue ${key} ya no existe en Jira.`, 'CONFLICT');
        if (placementOf(issue, state) !== destination) {
          moved.push(key);
        } else if (sprintId !== null && !state.sprints?.has(sprintId)) {
          throw conflict(
            `El sprint ${sprintId} ya no está abierto: ${key} no se devuelve para no sacarlo del trabajo vigente.`,
            'CONFLICT',
          );
        }
      }
      if (moved.length > 0) {
        throw conflict(
          `${moved.join(', ')} se movió en Jira después de aplicar: no se deshace para no pisarlo.`,
          'CONFLICT',
        );
      }
      for (const [sprintId, keys] of bySprint(op.before)) {
        if (sprintId === null) {
          if (op.type === 'move_to_sprint') await tasks.moveIssuesToBacklog(config, keys);
        } else {
          await tasks.moveIssuesToSprint(config, sprintId, keys);
        }
      }
      return;
    }
    case 'transition': {
      const issue = await current(op.key);
      if (issue.status.name.toLowerCase() !== op.after.toLowerCase()) {
        throw conflict(
          `${op.key} ya no está en «${op.after}» (está en «${issue.status.name}»): no se deshace para no pisarlo.`,
          'CONFLICT',
        );
      }
      await tasks.transitionIssue(config, op.key, op.before);
      return;
    }
  }
}

const INTERRUPTED = 'Se estaba aplicando cuando se cortó: revise en Jira si se hizo.';

/**
 * Estado final de un cambio según el resultado de cada operación. Lo que no se intentó queda
 * `skipped`. Una operación sin confirmar cuenta como posiblemente aplicada: el cambio queda
 * aplicado en parte, para poder revisarlo en Jira y deshacerlo.
 */
function outcomeOf(results: OpResult[], at: Date): ChangeOutcome {
  const settled = results.map((result): OpResult =>
    result.status === 'pending' ? { status: 'skipped' } : result,
  );
  const applied = settled.filter((result) => result.status === 'applied').length;
  const unconfirmed = settled.filter((result) => result.status === 'unconfirmed').length;
  const incomplete = settled.some((result) => result.code === CREATED_NOT_MOVED);
  const status: ChangeStatus =
    applied === settled.length && !incomplete
      ? 'applied'
      : applied + unconfirmed > 0
        ? 'partially_applied'
        : 'failed';
  return {
    status,
    results: settled,
    appliedAt: applied + unconfirmed > 0 ? at.toISOString() : null,
  };
}

export function createBacklogEngine(options: BacklogEngineOptions): BacklogEngine {
  const { store, repos, jira } = options;
  const now = options.now ?? (() => new Date());
  /** Una aplicación o un deshacer a la vez por cambio; solo vale dentro del proceso. */
  const running = new Set<number>();

  // Un cambio en `applying` al arrancar quedó a medias porque el gateway se cortó: se resuelve con
  // lo que se alcanzó a guardar y lo que no se confirmó queda marcado para revisarlo en Jira.
  try {
    for (const change of store.listByStatus('applying')) {
      store.save(change.id, ['applying'], outcomeOf(change.results, now()));
    }
  } catch {
    // Una fila ilegible no debe impedir que el gateway arranque.
  }

  function repoOf(change: BacklogChange): { repo: Repo; config: RepoConfig } {
    const repo = repos.get(change.repoId);
    if (!repo) throw repoNotFound(change.repoId);
    if (!repo.config.jira) {
      throw new AppError(
        'JIRA_NOT_LINKED',
        `El repositorio ${repo.owner}/${repo.name} no tiene un proyecto de Jira vinculado.`,
        400,
      );
    }
    return { repo, config: repo.config };
  }

  function requireJira(): BacklogJira {
    const live = typeof jira === 'function' ? jira() : jira;
    if (!live) {
      throw new AppError(
        'JIRA_NOT_CONFIGURED',
        'Faltan credenciales de Jira: conecte la cuenta desde la configuración del repositorio, o defina JIRA_BASE_URL, JIRA_EMAIL y JIRA_API_TOKEN y reinicie el gateway.',
        503,
      );
    }
    return live;
  }

  /** Credenciales, repositorio y escritura habilitada, en ese orden de error. */
  function writable(id: number) {
    const live = requireJira();
    const change = store.require(id);
    const { repo, config } = repoOf(change);
    if (!config.jira?.writeEnabled) {
      throw new AppError(
        'WRITE_DISABLED',
        `La escritura en Jira está deshabilitada para ${repo.owner}/${repo.name}: habilítela en la configuración del repositorio.`,
        403,
      );
    }
    return { live, change, config };
  }

  async function exclusive<T>(id: number, run: () => Promise<T>): Promise<T> {
    if (running.has(id)) {
      throw conflict('Este cambio ya se está aplicando o deshaciendo.', 'APPLY_IN_PROGRESS');
    }
    running.add(id);
    try {
      return await run();
    } finally {
      running.delete(id);
    }
  }

  async function previewOf(change: BacklogChange, config: RepoConfig, live: BacklogJira) {
    const state = await readJiraState(change.ops, config, live.reader);
    return buildPreview(change, state);
  }

  return {
    register(input) {
      const repo = repos.get(input.repoId);
      if (!repo) throw repoNotFound(input.repoId);
      const projectKey = repo.config.jira?.projectKey;
      if (!projectKey) {
        throw new AppError(
          'JIRA_NOT_LINKED',
          `El repositorio ${repo.owner}/${repo.name} no tiene un proyecto de Jira vinculado.`,
          400,
        );
      }
      const invalid = (detail: string) =>
        new AppError('INVALID_CHANGE_SET', `Cambio inválido: ${detail}`, 400);
      for (const op of input.ops) {
        for (const key of keysOf(op)) {
          if (!ISSUE_KEY.test(key)) throw invalid(`la clave ${key} no es un issue.`);
        }
        const own = op.type === 'add_link' || op.type === 'remove_link' ? [op.key] : keysOf(op);
        for (const key of own) {
          if (!key.startsWith(`${projectKey}-`)) throw invalid(`${key} no es de ${projectKey}.`);
        }
        if (
          (op.type === 'move_to_sprint' || op.type === 'create_issue') &&
          op.sprintId !== undefined &&
          !SPRINT_ID.test(op.sprintId)
        ) {
          throw invalid('el sprint no es válido.');
        }
        if (
          (op.type === 'move_to_sprint' || op.type === 'move_to_backlog') &&
          op.before.some((placement) => placement.sprintId && !SPRINT_ID.test(placement.sprintId))
        ) {
          throw invalid('un sprint de origen no es válido.');
        }
      }
      return store.create(input, now());
    },

    async preview(id) {
      const live = requireJira();
      const change = store.require(id);
      const { config } = repoOf(change);
      const body = await previewOf(change, config, live);
      return {
        id: change.id,
        repoId: change.repoId,
        originTool: change.originTool,
        title: change.title,
        summary: change.summary,
        status: change.status,
        ops: body.ops,
        hasConflicts: body.hasConflicts,
        writeEnabled: config.jira?.writeEnabled === true,
        previewHash: body.previewHash,
      };
    },

    async apply(id, previewHash) {
      const { live, change, config } = writable(id);
      return exclusive(id, async () => {
        if (change.status !== 'pending') {
          throw conflict(
            'Este cambio ya no está pendiente: no se puede aplicar de nuevo.',
            'CHANGE_NOT_PENDING',
          );
        }
        const body = await previewOf(change, config, live);
        if (body.previewHash !== previewHash) {
          throw conflict(
            'Jira o el cambio ya no coinciden con la vista previa: vuélvala a abrir.',
            'PREVIEW_MISMATCH',
          );
        }
        if (body.hasConflicts) {
          const conflicts: ChangeConflict[] = body.ops
            .filter((op) => op.conflictFields.length > 0)
            .map((op) => ({ opIndex: op.index, key: op.keys[0] ?? '', fields: op.conflictFields }));
          throw new AppError(
            'CONFLICT',
            'Algo cambió en Jira después de proponer el cambio: revise los campos marcados.',
            409,
            { conflicts },
          );
        }
        // Se marca `applying` antes de escribir en Jira y el resultado de cada operación se guarda
        // apenas termina: si el gateway se corta, al arrancar se sabe qué se alcanzó a hacer.
        const results: OpResult[] = change.ops.map(() => ({ status: 'pending' }));
        const progress = (): void => {
          if (!store.save(id, ['applying'], { status: 'applying', results })) {
            throw conflict(
              'El cambio se modificó mientras se aplicaba: puede haber operaciones ya aplicadas en Jira, revíselo allí antes de reintentar.',
              'CHANGE_NOT_PENDING',
            );
          }
        };
        if (!store.save(id, ['pending'], { status: 'applying', results })) {
          throw conflict('El cambio se modificó mientras se aplicaba.', 'CHANGE_NOT_PENDING');
        }
        let stopped = false;
        for (const [index, op] of change.ops.entries()) {
          // Marca de «en curso»: si el gateway se corta aquí, esta operación queda sin confirmar.
          results[index] = { status: 'unconfirmed', message: INTERRUPTED };
          progress();
          try {
            results[index] = { status: 'applied', ...(await execute(op, config, live.tasks)) };
          } catch (error) {
            if (error instanceof IssueCreatedError) {
              // El issue existe aunque no se pudo leer: se guarda su clave para no perder el
              // rastro ni crear un duplicado al reintentar.
              // Sin poder leerlo tampoco se mueve: el destino queda por revisar.
              results[index] = {
                status: 'applied',
                createdKey: error.createdKey,
                message: failureOf(error).message,
                ...(op.type === 'create_issue' && op.sprintId
                  ? {
                      code: CREATED_NOT_MOVED,
                      message: notMoved(error.createdKey, failureOf(error).message ?? ''),
                    }
                  : {}),
              };
            } else if (error instanceof AppError && error.code === 'JIRA_WRITE_UNCONFIRMED') {
              // Red o 5xx: la escritura pudo haberse aplicado. No es lo mismo que un rechazo.
              results[index] = { status: 'unconfirmed', ...failureOf(error) };
              stopped = true;
            } else {
              results[index] = { status: 'failed', ...failureOf(error) };
              stopped = true;
            }
          }
          progress();
          if (stopped) break;
        }
        // Aunque haya fallado, lo aplicado pudo cambiar issues que la caché todavía conserva.
        live.reader.invalidate(config);
        const outcome = outcomeOf(results, now());
        if (!store.save(id, ['applying'], outcome)) {
          throw conflict(
            'El cambio se modificó mientras se aplicaba y no se pudo guardar el resultado: puede haber operaciones ya aplicadas en Jira, revíselo allí antes de reintentar.',
            'CHANGE_NOT_PENDING',
          );
        }
        return store.require(id);
      });
    },

    async discard(id) {
      const change = store.require(id);
      return exclusive(id, async () => {
        if (change.status !== 'pending') {
          throw conflict(
            'Este cambio ya no está pendiente: no se puede descartar.',
            'CHANGE_NOT_PENDING',
          );
        }
        const outcome = { status: 'discarded' as const, results: change.results };
        if (!store.save(id, ['pending'], outcome)) {
          throw conflict('El cambio se modificó mientras se descartaba.', 'CHANGE_NOT_PENDING');
        }
        return store.require(id);
      });
    },

    async undo(id) {
      const { live, change, config } = writable(id);
      return exclusive(id, async () => {
        if (change.status !== 'applied' && change.status !== 'partially_applied') {
          throw conflict('Solo se puede deshacer un cambio aplicado.', 'CHANGE_NOT_UNDOABLE');
        }
        const results = change.results.map((result): OpResult => ({ ...result }));
        const undoable = (index: number) =>
          ['applied', 'undo_failed', 'unconfirmed'].includes(results[index]?.status ?? '');
        const indexes = [...change.ops.keys()].reverse().filter(undoable);
        if (indexes.every((index) => change.ops[index]!.type === 'create_issue')) {
          throw conflict(
            'Este cambio solo creó issues y eso no se deshace: bórrelos en Jira.',
            'NOTHING_TO_UNDO',
          );
        }
        let stopped = false;
        for (const index of indexes) {
          const op = change.ops[index]!;
          if (op.type === 'create_issue') {
            // Uno sin confirmar no tiene clave conocida: se deja como está para revisarlo en Jira.
            if (results[index]!.status === 'applied') {
              results[index] = { ...results[index]!, status: 'not_undoable' };
            }
            continue;
          }
          if (stopped) break;
          const wasUnconfirmed = results[index]!.status === 'unconfirmed';
          try {
            await revert(op, config, live);
            results[index] = { status: 'undone' };
          } catch (error) {
            if (wasUnconfirmed && error instanceof AppError && error.code === 'CONFLICT') {
              // Jira no está como lo habría dejado la operación: seguramente no se aplicó. Se deja
              // sin confirmar, con el motivo, y se sigue con las demás.
              results[index] = { status: 'unconfirmed', ...failureOf(error) };
            } else {
              results[index] = { ...results[index]!, status: 'undo_failed', ...failureOf(error) };
              stopped = true;
            }
          }
        }
        live.reader.invalidate(config);
        const pendingUndo = results.some(
          (result) =>
            result.status === 'applied' ||
            result.status === 'undo_failed' ||
            result.status === 'unconfirmed',
        );
        const status: ChangeStatus = pendingUndo ? change.status : 'undone';
        const outcome = {
          status,
          results,
          ...(status === 'undone' ? { undoneAt: now().toISOString() } : {}),
        };
        if (!store.save(id, [change.status], outcome)) {
          throw conflict('El cambio se modificó mientras se deshacía.', 'CHANGE_NOT_UNDOABLE');
        }
        return store.require(id);
      });
    },
  };
}
