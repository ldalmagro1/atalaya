import { resolve } from 'node:path';
import { runCoreMigrations, runMigrations, type Db } from '@atalaya/core';

/** `trace-matrix/db/migrations`, tanto desde `src/` como desde `dist/`. */
const MIGRATIONS_DIR = resolve(import.meta.dirname, '..', 'db', 'migrations');

/** Aplica las migraciones de la librería (caché de GitHub) y las de la matriz (`tracematrix_`). */
export function migrate(db: Db): void {
  runCoreMigrations(db);
  runMigrations({ db, service: 'tracematrix', prefix: 'tracematrix_', dir: MIGRATIONS_DIR });
}
