import { cpSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { openDatabase, runCoreMigrations, runMigrations } from '@atalaya/core';

const MIGRATIONS = resolve(import.meta.dirname, '..', '..', 'db', 'migrations');

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('migración 005 (estado applying)', () => {
  it('conserva las filas que ya había y acepta el estado nuevo', () => {
    // La base como estaba antes de 005: solo las migraciones anteriores.
    const before = mkdtempSync(join(tmpdir(), 'atalaya-mig-'));
    dirs.push(before);
    for (const name of readdirSync(MIGRATIONS)) {
      if (!name.startsWith('005_')) cpSync(join(MIGRATIONS, name), join(before, name));
    }
    const db = openDatabase({ path: ':memory:' });
    runCoreMigrations(db);
    const run = (dir: string) => runMigrations({ db, service: 'gateway', prefix: 'gateway_', dir });
    run(before);

    db.prepare(
      "INSERT INTO gateway_repos (owner, name, config_json) VALUES ('ejemplo', 'repo', '{}')",
    ).run();
    const insert = db.prepare(
      `INSERT INTO gateway_backlog_changes
         (repo_id, origin_tool, title, summary, status, ops_json, results_json, created_at, applied_at)
       VALUES (1, 'linter', ?, ?, ?, '[]', '[]', '2026-12-06T12:00:00.000Z', ?)`,
    );
    insert.run('Aplicado', 'Un resumen.', 'applied', '2026-12-06T12:05:00.000Z');
    insert.run('Pendiente', null, 'pending', null);
    expect(() => insert.run('Cortado', null, 'applying', null)).toThrow();

    expect(run(MIGRATIONS)).toEqual(['005_backlog_changes_applying.sql']);

    const rows = db
      .prepare(
        'SELECT id, title, summary, status, applied_at FROM gateway_backlog_changes ORDER BY id',
      )
      .all();
    expect(rows).toEqual([
      {
        id: 1,
        title: 'Aplicado',
        summary: 'Un resumen.',
        status: 'applied',
        applied_at: '2026-12-06T12:05:00.000Z',
      },
      { id: 2, title: 'Pendiente', summary: null, status: 'pending', applied_at: null },
    ]);
    // El estado nuevo ya se acepta, y los ids siguen en orden.
    const info = insert.run('Cortado', null, 'applying', null);
    expect(Number(info.lastInsertRowid)).toBe(3);
    expect(() => insert.run('Raro', null, 'otro', null)).toThrow();
    // El índice del historial sigue ahí.
    const index = db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND name = ?")
      .get('gateway_backlog_changes_repo');
    expect(index).toBeTruthy();
  });
});
