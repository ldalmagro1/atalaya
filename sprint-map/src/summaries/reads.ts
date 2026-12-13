import { z } from 'zod';
import { SprintSummaryIssue, type SprintMap } from '@atalaya/contracts';
import type { Db } from '@atalaya/core';

/** Lo que `get_sprint_state` le mostró a Claude de un sprint. */
export interface StateRead {
  readAt: string;
  sprintName: string;
  /** Las historias del sprint (sin las externas): el conjunto que se guarda con el resumen. */
  issues: SprintSummaryIssue[];
  /** Las claves que el texto nombra: historias, bloqueos de fuera y épicas. */
  knownKeys: string[];
}

const StoredRead = z.object({
  readAt: z.string(),
  sprintName: z.string(),
  issues: z.array(SprintSummaryIssue),
  knownKeys: z.array(z.string()),
});

/** De un mapa, lo que se guarda como leído por `get_sprint_state`. */
export function stateRead(map: SprintMap): StateRead {
  return {
    readAt: map.readAt,
    sprintName: map.header.sprint.name,
    issues: map.nodes
      .filter((node) => !node.external)
      .map((node) => ({ key: node.key, title: node.title })),
    knownKeys: [
      ...new Set(map.nodes.flatMap((node) => [node.key, ...(node.epic ? [node.epic.key] : [])])),
    ],
  };
}

/**
 * La última lectura de `get_sprint_state` por sprint. Solo la escribe esa herramienta: el mapa de
 * la web guarda sus instantáneas aparte, así que no puede cambiar el conjunto del resumen.
 */
export class StateReadStore {
  readonly #db: Db;

  constructor(db: Db) {
    this.#db = db;
  }

  save(repo: string, sprintId: string, read: StateRead): void {
    this.#db
      .prepare(
        `INSERT INTO sprintmap_state_reads
           (repo, sprint_id, read_at, sprint_name, issues_json, known_keys_json)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT (repo, sprint_id)
         DO UPDATE SET read_at = excluded.read_at, sprint_name = excluded.sprint_name,
           issues_json = excluded.issues_json, known_keys_json = excluded.known_keys_json`,
      )
      .run(
        repo.toLowerCase(),
        sprintId,
        read.readAt,
        read.sprintName,
        JSON.stringify(read.issues),
        JSON.stringify(read.knownKeys),
      );
  }

  /** `null` si no hay o si su forma ya no es válida. */
  read(repo: string, sprintId: string): StateRead | null {
    const row = this.#db
      .prepare(
        `SELECT read_at, sprint_name, issues_json, known_keys_json
         FROM sprintmap_state_reads WHERE repo = ? AND sprint_id = ?`,
      )
      .get(repo.toLowerCase(), sprintId) as
      | { read_at: string; sprint_name: string; issues_json: string; known_keys_json: string }
      | undefined;
    if (!row) return null;
    const parsed = StoredRead.safeParse({
      readAt: row.read_at,
      sprintName: row.sprint_name,
      issues: parseJson(row.issues_json),
      knownKeys: parseJson(row.known_keys_json),
    });
    return parsed.success ? parsed.data : null;
  }
}

/** JSON roto cuenta como forma inválida, no como error. */
export function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}
