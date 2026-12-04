import { resolve } from 'node:path';
import { runCoreMigrations, runMigrations, type Db } from '@atalaya/core';

/** `pr-reviewer/db/migrations`, tanto desde `src/` como desde `dist/`. */
const MIGRATIONS_DIR = resolve(import.meta.dirname, '..', 'db', 'migrations');

/** Aplica las migraciones de la librería y las del revisor (tablas `prreviewer_`). */
export function migrate(db: Db): void {
  runCoreMigrations(db);
  runMigrations({ db, service: 'prreviewer', prefix: 'prreviewer_', dir: MIGRATIONS_DIR });
}
