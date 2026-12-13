import type { TraceScanSummary, TraceScanWarning, TraceSourceType } from '@atalaya/contracts';
import type { Db } from '@atalaya/core';
import { referenceUrl, type ScanResult } from './scan.js';

/** Escaneos que se guardan por repositorio; los más viejos se borran al guardar uno nuevo. */
export const KEPT_SCANS = 3;

export interface NewScan extends ScanResult {
  repo: string;
  scannedAt: string;
}

const SOURCE_TYPES: readonly TraceSourceType[] = ['branch', 'commit', 'pull_request', 'test'];

/** Los escaneos de la matriz: cada uno con sus referencias exactas y sus claves parecidas. */
export class ScanStore {
  readonly #db: Db;

  constructor(db: Db) {
    this.#db = db;
  }

  /** Guarda el escaneo en una transacción y deja solo los últimos `KEPT_SCANS` del repositorio. */
  save(scan: NewScan): TraceScanSummary {
    const repo = scan.repo.toLowerCase();
    const insertScan = this.#db.prepare(
      `INSERT INTO tracematrix_scans
         (repo, base_branch, head_sha, test_files, warnings_json, scanned_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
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
    const oldScans = this.#db.prepare(
      `SELECT id FROM tracematrix_scans WHERE repo = ? ORDER BY id DESC LIMIT -1 OFFSET ?`,
    );
    const deleteRefs = this.#db.prepare(`DELETE FROM tracematrix_refs WHERE scan_id = ?`);
    const deleteSimilar = this.#db.prepare(
      `DELETE FROM tracematrix_similar_refs WHERE scan_id = ?`,
    );
    const deleteScan = this.#db.prepare(`DELETE FROM tracematrix_scans WHERE id = ?`);

    const write = this.#db.transaction((): number => {
      const scanId = Number(
        insertScan.run(
          repo,
          scan.baseBranch,
          scan.headSha,
          scan.testFiles,
          JSON.stringify(scan.warnings),
          scan.scannedAt,
        ).lastInsertRowid,
      );
      for (const row of scan.rows) {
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
      // Borrado explícito: no depende de que la conexión tenga activadas las claves foráneas.
      for (const { id } of oldScans.all(repo, KEPT_SCANS) as { id: number }[]) {
        deleteRefs.run(id);
        deleteSimilar.run(id);
        deleteScan.run(id);
      }
      return scanId;
    });
    const scanId = write();
    return this.summary(scanId)!;
  }

  /** El resumen de un escaneo guardado; `null` si no existe. */
  summary(scanId: number): TraceScanSummary | null {
    const scan = this.#db.prepare(`SELECT * FROM tracematrix_scans WHERE id = ?`).get(scanId) as
      ScanRow | undefined;
    if (!scan) return null;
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
      scanId: scan.id,
      repo: scan.repo,
      baseBranch: scan.base_branch,
      headSha: scan.head_sha,
      scannedAt: scan.scanned_at,
      refs,
      issues,
      similarRefs: similar,
      testFiles: scan.test_files,
      warnings: JSON.parse(scan.warnings_json) as TraceScanWarning[],
    };
  }
}

interface ScanRow {
  id: number;
  repo: string;
  base_branch: string;
  head_sha: string;
  test_files: number;
  warnings_json: string;
  scanned_at: string;
}
