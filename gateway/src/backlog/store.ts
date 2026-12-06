import {
  BacklogChange,
  ChangeOp,
  OpResult,
  type ChangeSetInput,
  type ChangeStatus,
} from '@atalaya/contracts';
import { AppError, type Db } from '@atalaya/core';
import { z } from 'zod';

interface Row {
  id: number;
  repo_id: number;
  origin_tool: string;
  title: string;
  summary: string | null;
  status: ChangeStatus;
  ops_json: string;
  results_json: string;
  created_at: string;
  applied_at: string | null;
  undone_at: string | null;
}

const COLUMNS = `id, repo_id, origin_tool, title, summary, status, ops_json, results_json,
  created_at, applied_at, undone_at`;

/** Tope del historial que devuelve el listado. */
export const MAX_HISTORY = 200;

export interface ChangeOutcome {
  status: ChangeStatus;
  results: OpResult[];
  appliedAt?: string | null;
  undoneAt?: string | null;
}

function corrupt(id: number): AppError {
  return new AppError(
    'BACKLOG_CHANGE_CORRUPT',
    `El cambio ${id} guardado no tiene un formato válido.`,
    500,
  );
}

function toChange(row: Row): BacklogChange {
  try {
    return BacklogChange.parse({
      id: row.id,
      repoId: row.repo_id,
      originTool: row.origin_tool,
      title: row.title,
      summary: row.summary,
      status: row.status,
      ops: z.array(ChangeOp).parse(JSON.parse(row.ops_json)),
      results: z.array(OpResult).parse(JSON.parse(row.results_json)),
      createdAt: row.created_at,
      appliedAt: row.applied_at,
      undoneAt: row.undone_at,
    });
  } catch {
    throw corrupt(row.id);
  }
}

/**
 * Acceso a `gateway_backlog_changes`. Guarda lo que propone una herramienta y, aparte, lo que
 * pasó con cada operación. No habla con Jira: eso es del motor.
 */
export class BacklogChangeStore {
  constructor(private readonly db: Db) {}

  /** Registra un `ChangeSet` ya validado como pendiente, con todos sus resultados pendientes. */
  create(input: ChangeSetInput, now = new Date()): BacklogChange {
    const results: OpResult[] = input.ops.map(() => ({ status: 'pending' }));
    const info = this.db
      .prepare(
        `INSERT INTO gateway_backlog_changes
           (repo_id, origin_tool, title, summary, ops_json, results_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.repoId,
        input.originTool,
        input.title,
        input.summary ?? null,
        JSON.stringify(input.ops),
        JSON.stringify(results),
        now.toISOString(),
      );
    return this.require(Number(info.lastInsertRowid));
  }

  get(id: number): BacklogChange | null {
    const row = this.db
      .prepare<[number], Row>(`SELECT ${COLUMNS} FROM gateway_backlog_changes WHERE id = ?`)
      .get(id);
    return row ? toChange(row) : null;
  }

  require(id: number): BacklogChange {
    const change = this.get(id);
    if (!change) {
      throw new AppError('BACKLOG_CHANGE_NOT_FOUND', `No existe el cambio ${id}.`, 404);
    }
    return change;
  }

  /** Los más recientes primero, hasta `MAX_HISTORY`. */
  list(repoId: number): BacklogChange[] {
    return this.db
      .prepare<[number, number], Row>(
        `SELECT ${COLUMNS} FROM gateway_backlog_changes
         WHERE repo_id = ? ORDER BY id DESC LIMIT ?`,
      )
      .all(repoId, MAX_HISTORY)
      .map(toChange);
  }

  /** Todos los cambios en un estado, de cualquier repositorio (para resolver los interrumpidos). */
  listByStatus(status: ChangeStatus): BacklogChange[] {
    return this.db
      .prepare<[string], Row>(`SELECT ${COLUMNS} FROM gateway_backlog_changes WHERE status = ?`)
      .all(status)
      .map(toChange);
  }

  /**
   * Guarda el resultado de aplicar o deshacer, solo si el estado actual es uno de `from`: dos
   * pedidos que se pisan no se sobrescriben. `false` si el estado ya era otro.
   */
  save(id: number, from: ChangeStatus[], outcome: ChangeOutcome): boolean {
    const marks = from.map(() => '?').join(', ');
    const sets = ['status = ?', 'results_json = ?'];
    const values: (string | number | null)[] = [outcome.status, JSON.stringify(outcome.results)];
    if (outcome.appliedAt !== undefined) {
      sets.push('applied_at = ?');
      values.push(outcome.appliedAt);
    }
    if (outcome.undoneAt !== undefined) {
      sets.push('undone_at = ?');
      values.push(outcome.undoneAt);
    }
    const info = this.db
      .prepare(
        `UPDATE gateway_backlog_changes SET ${sets.join(', ')}
         WHERE id = ? AND status IN (${marks})`,
      )
      .run(...values, id, ...from);
    return info.changes > 0;
  }
}
