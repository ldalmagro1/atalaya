import { z } from 'zod';
import {
  SprintSummary,
  SprintSummaryIssue,
  SprintSummaryItem,
  type SubmitSprintSummaryInput,
} from '@atalaya/contracts';
import type { Db } from '@atalaya/core';

export interface NewSprintSummary extends Pick<
  SubmitSprintSummaryInput,
  'summary' | 'risks' | 'suggestions'
> {
  repo: string;
  sprintId: string;
  sprintName: string;
  createdAt: string;
  reportedModel: string | null;
  issues: SprintSummaryIssue[];
}

interface Row {
  id: number;
  repo: string;
  sprint_id: string;
  sprint_name: string;
  created_at: string;
  reported_model: string | null;
  summary: string;
  risks_json: string;
  suggestions_json: string;
  issues_json: string;
}

const items = z.array(SprintSummaryItem);
const issues = z.array(SprintSummaryIssue);

/** Los resúmenes de cada sprint; el último es el de mayor id. */
export class SummaryStore {
  readonly #db: Db;

  constructor(db: Db) {
    this.#db = db;
  }

  create(input: NewSprintSummary): number {
    const result = this.#db
      .prepare(
        `INSERT INTO sprintmap_summaries
           (repo, sprint_id, sprint_name, created_at, reported_model, summary, risks_json,
            suggestions_json, issues_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.repo.toLowerCase(),
        input.sprintId,
        input.sprintName,
        input.createdAt,
        input.reportedModel,
        input.summary,
        JSON.stringify(input.risks),
        JSON.stringify(input.suggestions),
        JSON.stringify(input.issues),
      );
    return Number(result.lastInsertRowid);
  }

  /** El último resumen del sprint; `null` si no hay o si su forma ya no es válida. */
  latest(repo: string, sprintId: string): SprintSummary | null {
    const row = this.#db
      .prepare(
        `SELECT * FROM sprintmap_summaries WHERE repo = ? AND sprint_id = ?
         ORDER BY id DESC LIMIT 1`,
      )
      .get(repo.toLowerCase(), sprintId) as Row | undefined;
    if (!row) return null;
    const parsed = SprintSummary.safeParse({
      id: row.id,
      repo: row.repo,
      sprintId: row.sprint_id,
      sprintName: row.sprint_name,
      createdAt: row.created_at,
      reportedModel: row.reported_model,
      summary: row.summary,
      risks: items.parse(JSON.parse(row.risks_json)),
      suggestions: items.parse(JSON.parse(row.suggestions_json)),
      issues: issues.parse(JSON.parse(row.issues_json)),
    });
    return parsed.success ? parsed.data : null;
  }
}
