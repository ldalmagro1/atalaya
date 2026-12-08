import { resolve } from 'node:path';
import { runCoreMigrations, runMigrations, type Db } from '@atalaya/core';

/** `sprint-map/db/migrations`, tanto desde `src/` como desde `dist/`. */
const MIGRATIONS_DIR = resolve(import.meta.dirname, '..', 'db', 'migrations');

/** Aplica las migraciones de la librería y las del mapa (tablas `sprintmap_`). */
export function migrate(db: Db): void {
  runCoreMigrations(db);
  runMigrations({ db, service: 'sprintmap', prefix: 'sprintmap_', dir: MIGRATIONS_DIR });
}
