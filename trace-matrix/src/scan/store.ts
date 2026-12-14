import type {
  TraceScan,
  TraceScanSummary,
  TraceScanWarning,
  TraceSourceType,
} from '@atalaya/contracts';
import type { Db } from '@atalaya/core';
import { referenceUrl, type ScannedCommit, type ScannedPull, type ScanResult } from './scan.js';

/** Escaneos terminados que se guardan por repositorio; de los fallidos, solo el último. */
export const KEPT_SCANS = 3;

/** Por qué falló un escaneo, como lo devuelve `GET /scans/:id`. */
export interface ScanError {
  code: string;
  message: string;
}

/** Una referencia guardada: a un issue o, con `foundKey`, a una key parecida. */
export interface StoredRef {
  issueKey: string;
  type: TraceSourceType;
  id: string;
  url: string;
  location: string;
}

export interface StoredSimilarRef extends StoredRef {
  foundKey: string;
}

/** Todo lo que dejó un escaneo terminado, para el cruce. */
export interface ScanData {
  scanId: number;
  scannedAt: string;
  baseBranch: string;
  warnings: TraceScanWarning[];
  refs: StoredRef[];
  similar: StoredSimilarRef[];
  pulls: ScannedPull[];
  commits: ScannedCommit[];
}

const SOURCE_TYPES: readonly TraceSourceType[] = ['branch', 'commit', 'pull_request', 'test'];

/** Los escaneos de la matriz: su estado y, al terminar, sus referencias y claves parecidas. */
export class ScanStore {
  readonly #db: Db;

  constructor(db: Db) {
    this.#db = db;
  }

  /**
   * Registra un escaneo en curso del repositorio. Si ya hay uno, lo devuelve sin crear otro
   * (`created: false`).
   */
  start(repoName: string, startedAt: string): { scan: TraceScan; created: boolean } {
    const repo = repoName.toLowerCase();
    const running = this.#db.prepare(
      `SELECT id FROM tracematrix_scans WHERE repo = ? AND status = 'running'`,
    );
    const insert = this.#db.prepare(
      `INSERT INTO tracematrix_scans (repo, status, started_at) VALUES (?, 'running', ?)`,
    );
    const { scanId, created } = this.#db.transaction(() => {
      const existing = running.get(repo) as { id: number } | undefined;
      if (existing) return { scanId: existing.id, created: false };
      return { scanId: Number(insert.run(repo, startedAt).lastInsertRowid), created: true };
    })();
    return { scan: this.get(scanId)!, created };
  }

  /**
   * Guarda el resultado en una transacción, marca el escaneo como terminado y deja solo los
   * últimos `KEPT_SCANS` terminados del repositorio.
   */
  finish(scanId: number, result: ScanResult, finishedAt: string): void {
    const update = this.#db.prepare(
      `UPDATE tracematrix_scans
         SET status = 'done', finished_at = ?, base_branch = ?, head_sha = ?, test_files = ?,
             warnings_json = ?, config_key = ?
       WHERE id = ? AND status = 'running'`,
    );
    const insertPull = this.#db.prepare(
      `INSERT OR IGNORE INTO tracematrix_pulls
         (scan_id, number, title, url, state, base_ref, head_ref, head_sha)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    const insertCommit = this.#db.prepare(
      `INSERT OR IGNORE INTO tracematrix_commits (scan_id, sha, title, url, pulls_json)
       VALUES (?, ?, ?, ?, ?)`,
    );
    const insertRef = this.#db.prepare(
      `INSERT INTO tracematrix_refs
         (scan_id, issue_key, source_type, source_id, source_url, location)
       VALUES (?, ?, ?, ?, ?, ?)`,
    );
    const insertSimilar = this.#db.prepare(
      `INSERT INTO tracematrix_similar_refs
         (scan_id, found_key, suggested_key, source_type, source_id, source_url, location)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    );
    const repoOf = this.#db.prepare(`SELECT repo FROM tracematrix_scans WHERE id = ?`);
    const oldScans = this.#db.prepare(
      `SELECT id FROM tracematrix_scans WHERE repo = ? AND status = 'done'
       ORDER BY id DESC LIMIT -1 OFFSET ?`,
    );

    this.#db.transaction(() => {
      const updated = update.run(
        finishedAt,
        result.baseBranch,
        result.headSha,
        result.testFiles,
        JSON.stringify(result.warnings),
        result.configKey,
        scanId,
      );
      // Ya no está en curso (p. ej. se marcó interrumpido): no se guarda nada.
      if (updated.changes === 0) return;
      for (const row of result.rows) {
        const { type, id } = row.source;
        for (const found of row.refs) {
          const url = referenceUrl(row.source, found.location);
          insertRef.run(scanId, found.issueKey, type, id, url, found.location);
        }
        for (const found of row.similar) {
          const url = referenceUrl(row.source, found.location);
          insertSimilar.run(
            scanId,
            found.foundKey,
            found.suggestedKey,
            type,
            id,
            url,
            found.location,
          );
        }
      }
      for (const pull of result.pulls) {
        const { number, title, url, state, baseRef, headRef, headSha } = pull;
        insertPull.run(scanId, number, title, url, state, baseRef, headRef, headSha);
      }
      for (const commit of result.commits) {
        const { sha, title, url } = commit;
        insertCommit.run(scanId, sha, title, url, JSON.stringify(commit.pulls));
      }
      const { repo } = repoOf.get(scanId) as { repo: string };
      for (const { id } of oldScans.all(repo, KEPT_SCANS) as { id: number }[]) this.#delete(id);
    })();
  }

  /** Marca el escaneo como fallido; del repositorio queda solo este fallido. */
  fail(scanId: number, error: ScanError, finishedAt: string): void {
    const update = this.#db.prepare(
      `UPDATE tracematrix_scans
         SET status = 'failed', finished_at = ?, error_code = ?, error_message = ?
       WHERE id = ? AND status = 'running'`,
    );
    this.#db.transaction(() => {
      if (update.run(finishedAt, error.code, error.message, scanId).changes === 0) return;
      this.#keepLastFailed();
    })();
  }

  /**
   * Al arrancar el servicio: los escaneos que quedaron en curso se cortaron con el reinicio y se
   * marcan como fallidos. Devuelve cuántos.
   */
  interruptRunning(error: ScanError, finishedAt: string): number {
    const update = this.#db.prepare(
      `UPDATE tracematrix_scans
         SET status = 'failed', finished_at = ?, error_code = ?, error_message = ?
       WHERE status = 'running'`,
    );
    return this.#db.transaction(() => {
      const { changes } = update.run(finishedAt, error.code, error.message);
      if (changes > 0) this.#keepLastFailed();
      return changes;
    })();
  }

  /**
   * El último escaneo terminado del repositorio, si se hizo con esa configuración y no antes de
   * `since`; `null` si hay que volver a escanear.
   */
  findRecent(repoName: string, configKey: string, since: string): number | null {
    const last = this.#db
      .prepare(
        `SELECT id, config_key, finished_at FROM tracematrix_scans
         WHERE repo = ? AND status = 'done' ORDER BY id DESC LIMIT 1`,
      )
      .get(repoName.toLowerCase()) as
      { id: number; config_key: string | null; finished_at: string } | undefined;
    if (!last || last.config_key !== configKey || last.finished_at < since) return null;
    return last.id;
  }

  /** Lo que dejó un escaneo terminado; `null` si no existe o no terminó. */
  data(scanId: number): ScanData | null {
    const scan = this.#db
      .prepare(`SELECT * FROM tracematrix_scans WHERE id = ? AND status = 'done'`)
      .get(scanId) as ScanRow | undefined;
    if (!scan) return null;
    const refs = this.#db
      .prepare(
        `SELECT issue_key AS issueKey, source_type AS type, source_id AS id, source_url AS url,
                location
         FROM tracematrix_refs WHERE scan_id = ? ORDER BY id`,
      )
      .all(scanId) as StoredRef[];
    const similar = this.#db
      .prepare(
        `SELECT suggested_key AS issueKey, found_key AS foundKey, source_type AS type,
                source_id AS id, source_url AS url, location
         FROM tracematrix_similar_refs WHERE scan_id = ? ORDER BY id`,
      )
      .all(scanId) as StoredSimilarRef[];
    const pulls = this.#db
      .prepare(
        `SELECT number, title, url, state, base_ref AS baseRef, head_ref AS headRef,
                head_sha AS headSha
         FROM tracematrix_pulls WHERE scan_id = ? ORDER BY number`,
      )
      .all(scanId) as ScannedPull[];
    const commits = this.#db
      .prepare(
        `SELECT sha, title, url, pulls_json FROM tracematrix_commits
         WHERE scan_id = ? ORDER BY rowid`,
      )
      .all(scanId) as (Omit<ScannedCommit, 'pulls'> & { pulls_json: string })[];
    return {
      scanId,
      scannedAt: scan.finished_at!,
      baseBranch: scan.base_branch!,
      warnings: JSON.parse(scan.warnings_json!) as TraceScanWarning[],
      refs,
      similar,
      pulls,
      commits: commits.map(({ pulls_json, ...commit }) => ({
        ...commit,
        pulls: JSON.parse(pulls_json) as number[],
      })),
    };
  }

  /** El escaneo con su estado; `null` si no existe (o ya se borró). */
  get(scanId: number): TraceScan | null {
    const scan = this.#db.prepare(`SELECT * FROM tracematrix_scans WHERE id = ?`).get(scanId) as
      ScanRow | undefined;
    if (!scan) return null;
    const base = { scanId: scan.id, repo: scan.repo, startedAt: scan.started_at };
    if (scan.status === 'running') return { ...base, status: 'running' };
    if (scan.status === 'failed') {
      return {
        ...base,
        status: 'failed',
        finishedAt: scan.finished_at!,
        error: { code: scan.error_code!, message: scan.error_message! },
      };
    }
    return { ...base, status: 'done', summary: this.#summary(scan) };
  }

  /** Por repositorio, el fallido más nuevo; los anteriores se borran. */
  #keepLastFailed(): void {
    const old = this.#db
      .prepare(
        `SELECT id FROM tracematrix_scans AS s WHERE status = 'failed' AND id < (
           SELECT MAX(id) FROM tracematrix_scans WHERE repo = s.repo AND status = 'failed'
         )`,
      )
      .all() as { id: number }[];
    for (const { id } of old) this.#delete(id);
  }

  /** Borrado explícito: no depende de que la conexión tenga activadas las claves foráneas. */
  #delete(scanId: number): void {
    this.#db.prepare(`DELETE FROM tracematrix_refs WHERE scan_id = ?`).run(scanId);
    this.#db.prepare(`DELETE FROM tracematrix_similar_refs WHERE scan_id = ?`).run(scanId);
    this.#db.prepare(`DELETE FROM tracematrix_pulls WHERE scan_id = ?`).run(scanId);
    this.#db.prepare(`DELETE FROM tracematrix_commits WHERE scan_id = ?`).run(scanId);
    this.#db.prepare(`DELETE FROM tracematrix_scans WHERE id = ?`).run(scanId);
  }

  #summary(scan: ScanRow): TraceScanSummary {
    const scanId = scan.id;
    const counts = this.#db
      .prepare(
        `SELECT source_type AS type, COUNT(*) AS total FROM tracematrix_refs
         WHERE scan_id = ? GROUP BY source_type`,
      )
      .all(scanId) as { type: TraceSourceType; total: number }[];
    const refs = Object.fromEntries(SOURCE_TYPES.map((type) => [type, 0])) as Record<
      TraceSourceType,
      number
    >;
    for (const { type, total } of counts) refs[type] = total;
    const { issues } = this.#db
      .prepare(`SELECT COUNT(DISTINCT issue_key) AS issues FROM tracematrix_refs WHERE scan_id = ?`)
      .get(scanId) as { issues: number };
    const { similar } = this.#db
      .prepare(`SELECT COUNT(*) AS similar FROM tracematrix_similar_refs WHERE scan_id = ?`)
      .get(scanId) as { similar: number };
    return {
      scanId,
      repo: scan.repo,
      baseBranch: scan.base_branch!,
      headSha: scan.head_sha!,
      scannedAt: scan.finished_at!,
      refs,
      issues,
      similarRefs: similar,
      testFiles: scan.test_files!,
      warnings: JSON.parse(scan.warnings_json!) as TraceScanWarning[],
    };
  }
}

interface ScanRow {
  id: number;
  repo: string;
  status: 'running' | 'done' | 'failed';
  started_at: string;
  finished_at: string | null;
  base_branch: string | null;
  head_sha: string | null;
  test_files: number | null;
  warnings_json: string | null;
  error_code: string | null;
  error_message: string | null;
}
