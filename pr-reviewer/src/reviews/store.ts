import { z } from 'zod';
import {
  Finding,
  ReviewSummary,
  SuggestedChange,
  type FindingStatus,
  type ReviewDetail,
  type UpdateFindingBody,
} from '@atalaya/contracts';
import type { Db, RepoRef } from '@atalaya/core';
import type { PreparedFinding } from './postprocess.js';
import type { PastReview } from './history.js';

export interface NewReview {
  repo: RepoRef;
  prNumber: number;
  prTitle: string;
  prUrl: string;
  headSha: string;
  baseSha: string;
  reportedModel: string | null;
  focusNote: string | null;
  files: string[];
  summary: string;
  risk: string;
  findings: PreparedFinding[];
}

const Files = z.array(z.string());
const StoredSuggestion = SuggestedChange.extend({ original: z.string() });

const REVIEW_COLUMNS = `
  r.id, r.repo_owner AS repoOwner, r.repo_name AS repoName, r.pr_number AS prNumber,
  r.pr_title AS prTitle, r.pr_url AS prUrl, r.head_sha AS headSha, r.base_sha AS baseSha,
  r.reported_model AS reportedModel, r.focus_note AS focusNote, r.files_json AS filesJson,
  CASE WHEN r.discarded_at IS NULL THEN r.status ELSE 'discarded' END AS status, r.summary, r.risk, r.published_at AS publishedAt, r.published_url AS publishedUrl,
  r.created_at AS createdAt,
  (SELECT COUNT(*) FROM prreviewer_findings f WHERE f.review_id = r.id) AS findingCount,
  (SELECT COUNT(*) FROM prreviewer_findings f
    WHERE f.review_id = r.id AND f.status = 'accepted') AS acceptedCount`;

const FINDING_COLUMNS = `
  id, idx, severity, category, file, line_start AS lineStart, line_end AS lineEnd, title,
  explanation, suggestion, confidence, evidence, status, outside_changes AS outsideChanges,
  suggested_change AS suggestedChange, publish_suggestion AS publishSuggestion`;

const parseFiles = (json: string): string[] => Files.parse(JSON.parse(json));

function toSummary(row: unknown): ReviewSummary {
  const { filesJson, ...rest } = row as Record<string, unknown> & { filesJson: string };
  return ReviewSummary.parse({ ...rest, files: parseFiles(filesJson) });
}

function toFinding(row: unknown): Finding {
  const { suggestedChange, publishSuggestion, ...raw } = row as Record<string, unknown> & {
    suggestedChange: string | null;
  };
  return Finding.parse({
    ...raw,
    outsideChanges: raw['outsideChanges'] === 1,
    // Sin sugerencia, el hallazgo queda como antes de existir el campo.
    ...(suggestedChange !== null && {
      suggestedChange: StoredSuggestion.parse(JSON.parse(suggestedChange)),
      publishSuggestion: publishSuggestion === 1,
    }),
  });
}

/** Borradores de revisión y sus hallazgos (tablas `prreviewer_`). */
export class ReviewStore {
  readonly #db: Db;

  constructor(db: Db) {
    this.#db = db;
  }

  /** Guarda la revisión como borrador, con sus hallazgos en el orden recibido. */
  create(review: NewReview): number {
    const insertReview = this.#db.prepare(
      `INSERT INTO prreviewer_reviews
         (repo_owner, repo_name, pr_number, pr_title, pr_url, head_sha, base_sha,
          reported_model, focus_note, files_json, status, summary, risk)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'draft', ?, ?)`,
    );
    const insertFinding = this.#db.prepare(
      `INSERT INTO prreviewer_findings
         (review_id, idx, severity, category, file, line_start, line_end, title, explanation,
          suggestion, confidence, evidence, outside_changes, suggested_change)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    return this.#db.transaction(() => {
      const { lastInsertRowid } = insertReview.run(
        review.repo.owner,
        review.repo.name,
        review.prNumber,
        review.prTitle,
        review.prUrl,
        review.headSha,
        review.baseSha,
        review.reportedModel,
        review.focusNote,
        JSON.stringify(review.files),
        review.summary,
        review.risk,
      );
      const id = Number(lastInsertRowid);
      review.findings.forEach((finding, idx) => {
        insertFinding.run(
          id,
          idx,
          finding.severity,
          finding.category,
          finding.file,
          finding.line_start,
          finding.line_end,
          finding.title,
          finding.explanation,
          finding.suggestion,
          finding.confidence,
          finding.evidence,
          finding.outsideChanges ? 1 : 0,
          finding.suggestedChange ? JSON.stringify(finding.suggestedChange) : null,
        );
      });
      return id;
    })();
  }

  /** Revisiones de un repo, las más recientes primero. */
  list(repo: RepoRef): ReviewSummary[] {
    return this.#db
      .prepare(
        `SELECT ${REVIEW_COLUMNS} FROM prreviewer_reviews r
         WHERE r.repo_owner = ? COLLATE NOCASE AND r.repo_name = ? COLLATE NOCASE
         ORDER BY r.created_at DESC, r.id DESC`,
      )
      .all(repo.owner, repo.name)
      .map(toSummary);
  }

  /** La revisión más reciente de un PR que no se descartó, con sus hallazgos. */
  latestForPull(repo: RepoRef, prNumber: number): ReviewDetail | null {
    const latest = this.list(repo).find(
      (review) => review.prNumber === prNumber && review.status !== 'discarded',
    );
    return latest ? this.get(latest.id) : null;
  }

  get(id: number): ReviewDetail | null {
    const row = this.#db
      .prepare(`SELECT ${REVIEW_COLUMNS} FROM prreviewer_reviews r WHERE r.id = ?`)
      .get(id);
    if (!row) return null;
    const findings = this.#db
      .prepare(
        `SELECT ${FINDING_COLUMNS} FROM prreviewer_findings WHERE review_id = ? ORDER BY idx`,
      )
      .all(id)
      .map(toFinding);
    return { ...toSummary(row), findings };
  }

  getFinding(reviewId: number, findingId: number): Finding | null {
    const row = this.#db
      .prepare(`SELECT ${FINDING_COLUMNS} FROM prreviewer_findings WHERE review_id = ? AND id = ?`)
      .get(reviewId, findingId);
    return row ? toFinding(row) : null;
  }

  updateFinding(reviewId: number, findingId: number, changes: UpdateFindingBody): void {
    const current = this.getFinding(reviewId, findingId);
    if (!current) return;
    const next = { ...current, ...changes };
    this.#db
      .prepare(
        `UPDATE prreviewer_findings
         SET status = ?, title = ?, explanation = ?, suggestion = ?, severity = ?,
             publish_suggestion = ?
         WHERE review_id = ? AND id = ?`,
      )
      .run(
        next.status,
        next.title,
        next.explanation,
        next.suggestion,
        next.severity,
        next.publishSuggestion === false ? 0 : 1,
        reviewId,
        findingId,
      );
  }

  setStatus(reviewId: number, ids: number[], status: FindingStatus): void {
    const update = this.#db.prepare(
      'UPDATE prreviewer_findings SET status = ? WHERE review_id = ? AND id = ?',
    );
    this.#db.transaction(() => {
      for (const id of ids) update.run(status, reviewId, id);
    })();
  }

  /** Solo un borrador pasa a publicado. */
  markPublished(id: number, url: string): void {
    this.#db
      .prepare(
        `UPDATE prreviewer_reviews
         SET status = 'published', published_at = datetime('now'), published_url = ?
         WHERE id = ? AND status = 'draft' AND discarded_at IS NULL`,
      )
      .run(url, id);
  }

  /** Solo un borrador se descarta; restaurarlo lo deja como estaba. */
  setDiscarded(id: number, discarded: boolean): void {
    this.#db
      .prepare(
        `UPDATE prreviewer_reviews
         SET discarded_at = CASE WHEN ? THEN datetime('now') END
         WHERE id = ? AND status = 'draft'`,
      )
      .run(discarded ? 1 : 0, id);
  }

  delete(id: number): boolean {
    return this.#db.prepare('DELETE FROM prreviewer_reviews WHERE id = ?').run(id).changes > 0;
  }

  /** Revisiones sin descartar con algún hallazgo aceptado, las más recientes primero. */
  acceptedHistory(repo: RepoRef): PastReview[] {
    const accepted = this.#db.prepare(
      `SELECT title, file FROM prreviewer_findings
       WHERE review_id = ? AND status = 'accepted' ORDER BY idx`,
    );
    return this.list(repo)
      .filter((review) => review.status !== 'discarded' && review.acceptedCount > 0)
      .map((review) => ({
        prNumber: review.prNumber,
        createdAt: review.createdAt,
        files: review.files,
        accepted: accepted.all(review.id) as PastReview['accepted'],
      }));
  }
}
