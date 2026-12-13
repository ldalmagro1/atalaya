import { SprintMap } from '@atalaya/contracts';
import type { Db } from '@atalaya/core';

/** La última instantánea de cada sprint; de ella sale el conjunto de historias del resumen (ATAL-80). */
export class SnapshotStore {
  readonly #db: Db;

  constructor(db: Db) {
    this.#db = db;
  }

  save(repo: string, map: SprintMap): void {
    this.#db
      .prepare(
        `INSERT INTO sprintmap_snapshots (repo, sprint_id, read_at, map_json)
         VALUES (?, ?, ?, ?)
         ON CONFLICT (repo, sprint_id)
         DO UPDATE SET read_at = excluded.read_at, map_json = excluded.map_json`,
      )
      .run(repo.toLowerCase(), map.header.sprint.id, map.readAt, JSON.stringify(map));
  }

  /** `null` si no hay o si su forma ya no es válida. */
  read(repo: string, sprintId: string): SprintMap | null {
    const row = this.#db
      .prepare('SELECT map_json FROM sprintmap_snapshots WHERE repo = ? AND sprint_id = ?')
      .get(repo.toLowerCase(), sprintId) as { map_json: string } | undefined;
    if (!row) return null;
    const parsed = SprintMap.safeParse(JSON.parse(row.map_json));
    return parsed.success ? parsed.data : null;
  }
}
