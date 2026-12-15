import type { TraceCoverage, TraceFinding, TraceMatrix, TraceRow } from '@atalaya/contracts';
import type { Db } from '@atalaya/core';

/**
 * Matrices terminadas de cada repositorio que conservan sus filas y hallazgos. De las anteriores
 * queda la cobertura, para ver la evolución.
 */
export const KEPT_MATRICES = 5;

/** El alcance ya resuelto de una matriz. */
export type MatrixScope = TraceMatrix['scope'];

export interface MatrixData {
  scanId: number;
  scannedAt: string;
  issuesReadAt: string;
  stale: boolean;
  coverage: TraceCoverage;
  rows: TraceRow[];
  findings: TraceFinding[];
  warnings: string[];
}

/** Lo que, además del alcance, hace distinto un pedido de otro. */
export interface MatrixRequestKey {
  /** La configuración del repositorio que cambia el resultado. */
  config: string;
  refresh: boolean;
}

export interface MatrixError {
  code: string;
  message: string;
}

interface MatrixRecord {
  id: number;
  repo: string;
  scope_json: string;
  request_key: string;
  status: 'running' | 'done' | 'failed';
  started_at: string;
  finished_at: string | null;
  scan_id: number | null;
  scanned_at: string | null;
  issues_read_at: string | null;
  stale: number | null;
  coverage_json: string | null;
  warnings_json: string | null;
  findings_json: string | null;
  error_code: string | null;
  error_message: string | null;
}

export class MatrixStore {
  readonly #db: Db;

  constructor(db: Db) {
    this.#db = db;
  }

  /**
   * Registra una matriz en curso. Si ya hay una del repositorio con el mismo alcance y la misma
   * configuración, la devuelve sin crear otra (`created: false`); un pedido con `refresh` no se
   * suma a una que no lo tiene.
   */
  start(
    repoName: string,
    scope: MatrixScope,
    request: MatrixRequestKey,
    startedAt: string,
  ): { matrix: TraceMatrix; created: boolean } {
    const repo = repoName.toLowerCase();
    const scopeJson = JSON.stringify(scope);
    const refresh = request.refresh ? 1 : 0;
    const running = this.#db.prepare(
      `SELECT id FROM tracematrix_matrices
       WHERE repo = ? AND scope_json = ? AND request_key = ? AND refresh >= ?
         AND status = 'running'
       ORDER BY refresh DESC LIMIT 1`,
    );
    const insert = this.#db.prepare(
      `INSERT INTO tracematrix_matrices
         (repo, scope_json, request_key, refresh, status, started_at)
       VALUES (?, ?, ?, ?, 'running', ?)`,
    );
    const { id, created } = this.#db.transaction(() => {
      const found = running.get(repo, scopeJson, request.config, refresh) as
        { id: number } | undefined;
      if (found) return { id: found.id, created: false };
      const added = insert.run(repo, scopeJson, request.config, refresh, startedAt);
      return { id: Number(added.lastInsertRowid), created: true };
    })();
    return { matrix: this.get(id)!, created };
  }

  /** Guarda el resultado y borra el detalle de las matrices que ya no se conservan enteras. */
  finish(matrixId: number, data: MatrixData, finishedAt: string): void {
    const update = this.#db.prepare(
      `UPDATE tracematrix_matrices
         SET status = 'done', finished_at = ?, scan_id = ?, scanned_at = ?, issues_read_at = ?,
             stale = ?, coverage_json = ?, warnings_json = ?, findings_json = ?
       WHERE id = ? AND status = 'running'`,
    );
    const insertRow = this.#db.prepare(
      `INSERT INTO tracematrix_rows (matrix_id, position, row_id, status, row_json)
       VALUES (?, ?, ?, ?, ?)`,
    );
    this.#db.transaction(() => {
      const updated = update.run(
        finishedAt,
        data.scanId,
        data.scannedAt,
        data.issuesReadAt,
        data.stale ? 1 : 0,
        JSON.stringify(data.coverage),
        JSON.stringify(data.warnings),
        JSON.stringify(data.findings),
        matrixId,
      );
      // Ya no está en curso (p. ej. se marcó interrumpida): no se guarda nada.
      if (updated.changes === 0) return;
      data.rows.forEach((row, position) => {
        insertRow.run(matrixId, position, row.id, row.status, JSON.stringify(row));
      });
      this.#prune(matrixId);
    })();
  }

  /** Marca la matriz como fallida; de su repositorio y alcance queda solo esta fallida. */
  fail(matrixId: number, error: MatrixError, finishedAt: string): void {
    const update = this.#db.prepare(
      `UPDATE tracematrix_matrices
         SET status = 'failed', finished_at = ?, error_code = ?, error_message = ?
       WHERE id = ? AND status = 'running'`,
    );
    this.#db.transaction(() => {
      if (update.run(finishedAt, error.code, error.message, matrixId).changes === 0) return;
      this.#keepLastFailed();
    })();
  }

  /** Al arrancar: las que quedaron en curso se cortaron con el reinicio. */
  interruptRunning(error: MatrixError, finishedAt: string): void {
    const update = this.#db.prepare(
      `UPDATE tracematrix_matrices
         SET status = 'failed', finished_at = ?, error_code = ?, error_message = ?
       WHERE status = 'running'`,
    );
    this.#db.transaction(() => {
      if (update.run(finishedAt, error.code, error.message).changes > 0) this.#keepLastFailed();
    })();
  }

  /** La última matriz terminada del repositorio y alcance, con su detalle; `null` si no hay. */
  latestDone(repoName: string, scope: MatrixScope): TraceMatrix | null {
    const found = this.#db
      .prepare(
        `SELECT id FROM tracematrix_matrices
         WHERE repo = ? AND scope_json = ? AND status = 'done' AND findings_json IS NOT NULL
         ORDER BY id DESC LIMIT 1`,
      )
      .get(repoName.toLowerCase(), JSON.stringify(scope)) as { id: number } | undefined;
    return found ? this.get(found.id) : null;
  }

  /** La matriz con su estado; `null` si no existe o ya no conserva el detalle. */
  get(matrixId: number): TraceMatrix | null {
    const record = this.#db
      .prepare(`SELECT * FROM tracematrix_matrices WHERE id = ?`)
      .get(matrixId) as MatrixRecord | undefined;
    if (!record) return null;
    const base = {
      matrixId: record.id,
      repo: record.repo,
      startedAt: record.started_at,
      scope: JSON.parse(record.scope_json) as MatrixScope,
    };
    if (record.status === 'running') return { ...base, status: 'running' };
    if (record.status === 'failed') {
      return {
        ...base,
        status: 'failed',
        finishedAt: record.finished_at!,
        error: { code: record.error_code!, message: record.error_message! },
      };
    }
    if (record.findings_json === null) return null;
    const rows = this.#db
      .prepare(`SELECT row_json FROM tracematrix_rows WHERE matrix_id = ? ORDER BY position`)
      .all(matrixId) as { row_json: string }[];
    return {
      ...base,
      status: 'done',
      finishedAt: record.finished_at!,
      scanId: record.scan_id!,
      scannedAt: record.scanned_at!,
      issuesReadAt: record.issues_read_at!,
      previousPercent: this.#previousPercent(record),
      stale: record.stale === 1,
      coverage: JSON.parse(record.coverage_json!) as TraceCoverage,
      rows: rows.map((row) => JSON.parse(row.row_json) as TraceRow),
      findings: JSON.parse(record.findings_json) as TraceFinding[],
      warnings: JSON.parse(record.warnings_json!) as string[],
    };
  }

  /** La cobertura de la matriz terminada anterior del mismo repositorio, alcance y configuración. */
  #previousPercent(record: MatrixRecord): number | null {
    const previous = this.#db
      .prepare(
        `SELECT coverage_json FROM tracematrix_matrices
         WHERE repo = ? AND scope_json = ? AND request_key = ? AND status = 'done' AND id < ?
         ORDER BY id DESC LIMIT 1`,
      )
      .get(record.repo, record.scope_json, record.request_key, record.id) as
      { coverage_json: string } | undefined;
    if (!previous) return null;
    return (JSON.parse(previous.coverage_json) as TraceCoverage).percent;
  }

  /** Del repositorio de `matrixId`, solo las últimas `KEPT_MATRICES` conservan el detalle. */
  #prune(matrixId: number): void {
    const old = this.#db
      .prepare(
        `SELECT id FROM tracematrix_matrices
         WHERE repo = (SELECT repo FROM tracematrix_matrices WHERE id = ?)
           AND status = 'done' AND findings_json IS NOT NULL
         ORDER BY id DESC LIMIT -1 OFFSET ?`,
      )
      .all(matrixId, KEPT_MATRICES) as { id: number }[];
    for (const { id } of old) {
      this.#db.prepare(`DELETE FROM tracematrix_rows WHERE matrix_id = ?`).run(id);
      this.#db.prepare(`UPDATE tracematrix_matrices SET findings_json = NULL WHERE id = ?`).run(id);
    }
  }

  /** De cada pedido igual queda la fallida más nueva; las anteriores se borran (sin filas). */
  #keepLastFailed(): void {
    this.#db
      .prepare(
        `DELETE FROM tracematrix_matrices WHERE status = 'failed' AND id < (
           SELECT MAX(id) FROM tracematrix_matrices AS m
           WHERE m.repo = tracematrix_matrices.repo AND m.scope_json = tracematrix_matrices.scope_json
             AND m.request_key = tracematrix_matrices.request_key
             AND m.refresh = tracematrix_matrices.refresh AND m.status = 'failed'
         )`,
      )
      .run();
  }
}
