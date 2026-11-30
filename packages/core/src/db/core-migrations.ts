import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { runMigrations } from './migrate.js';
import type { Db } from './open.js';

// Se parte de la ubicación del paquete y no de la de este archivo: en producción este código va
// empaquetado dentro de `<servicio>/dist/index.js`.
const CORE_ENTRY = createRequire(import.meta.url).resolve('@atalaya/core');
const CORE_MIGRATIONS_DIR = resolve(dirname(CORE_ENTRY), '..', 'db', 'migrations');

/**
 * Aplica las migraciones de la librería (tablas `core_`). Cada proceso que usa la base la llama
 * al arrancar: es idempotente y soporta que varios arranquen a la vez.
 */
export function runCoreMigrations(db: Db): string[] {
  return runMigrations({ db, service: 'core', prefix: 'core_', dir: CORE_MIGRATIONS_DIR });
}
