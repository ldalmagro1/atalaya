import type { z } from 'zod';
import type { Db } from '../db/open.js';

export interface JiraCacheEntry<T> {
  payload: T;
  /** ISO 8601: cuándo se pidió a Jira. */
  fetchedAt: string;
}

/**
 * Acceso a `core_jira_cache`. Solo la librería lee y escribe esa tabla. `scope` es
 * `<sitio>/<projectKey>` y `cacheKey` identifica la operación y sus parámetros.
 */
export class JiraCache {
  readonly #db: Db;

  constructor(db: Db) {
    this.#db = db;
  }

  /** `null` si no hay entrada o si lo guardado no cumple el schema (cuenta como no cacheado). */
  read<T>(scope: string, cacheKey: string, schema: z.ZodType<T>): JiraCacheEntry<T> | null {
    const row = this.#db
      .prepare<[string, string], { payload_json: string; fetched_at: string }>(
        'SELECT payload_json, fetched_at FROM core_jira_cache WHERE scope = ? AND cache_key = ?',
      )
      .get(scope, cacheKey);
    if (!row) return null;
    let raw: unknown;
    try {
      raw = JSON.parse(row.payload_json);
    } catch {
      return null;
    }
    const parsed = schema.safeParse(raw);
    return parsed.success ? { payload: parsed.data, fetchedAt: row.fetched_at } : null;
  }

  write(scope: string, cacheKey: string, payload: unknown, fetchedAt: string): void {
    this.#db
      .prepare(
        `INSERT INTO core_jira_cache (scope, cache_key, payload_json, fetched_at) VALUES (?, ?, ?, ?)
         ON CONFLICT (scope, cache_key) DO UPDATE SET
           payload_json = excluded.payload_json,
           fetched_at = excluded.fetched_at`,
      )
      .run(scope, cacheKey, JSON.stringify(payload), fetchedAt);
  }

  delete(scope: string, cacheKey: string): void {
    this.#db
      .prepare('DELETE FROM core_jira_cache WHERE scope = ? AND cache_key = ?')
      .run(scope, cacheKey);
  }

  /**
   * Borra, en todos los scopes, las entradas pedidas a Jira antes de `before` (ISO 8601) cuya
   * clave no empieza con `keepPrefix`. Devuelve cuántas borró.
   */
  prune(before: string, keepPrefix: string): number {
    return this.#db
      .prepare(
        'DELETE FROM core_jira_cache WHERE fetched_at < ? AND substr(cache_key, 1, length(?)) <> ?',
      )
      .run(before, keepPrefix, keepPrefix).changes;
  }

  /**
   * Borra las entradas del `scope` cuya clave empieza con `prefix`; sin él, todas las del scope.
   * Devuelve cuántas borró.
   */
  clear(scope: string, prefix = ''): number {
    // `substr` en vez de `LIKE`: `_` es válido en una clave y en `LIKE` es un comodín.
    return this.#db
      .prepare(
        'DELETE FROM core_jira_cache WHERE scope = ? AND substr(cache_key, 1, length(?)) = ?',
      )
      .run(scope, prefix, prefix).changes;
  }
}
