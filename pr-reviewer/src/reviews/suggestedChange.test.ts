import { copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Finding, FindingOutput } from '@atalaya/contracts';
import { openDatabase, runCoreMigrations, runMigrations, type PullFile } from '@atalaya/core';
import { migrate } from '../db.js';
import { annotatePatch } from '../diff/annotate.js';
import { testDb } from '../test-db.js';
import { codeBlock, safeBlock } from './publishMarkdown.js';
import { buildPublishPlan, type PublishedReview } from './publishPlan.js';
import { ReviewStore } from './store.js';
import { checkSuggestions } from './suggestions.js';

const REVIEW: PublishedReview = {
  summary: 'Resumen de la revisión de ejemplo.',
  reportedModel: null,
  headSha: 'a'.repeat(40),
};
const PATCH = '@@ -1,2 +1,3 @@\n uno\n+dos\r\n tres';
const VALID = new Map([['src/a.ts', annotatePatch(PATCH).validNewLines]]);
const FILES: PullFile[] = [
  { filename: 'src/a.ts', status: 'modified', additions: 1, deletions: 0, patch: PATCH },
];
const REPLACEMENT = "import x from '@acme/x'; // <div>";

const finding = (rest: Partial<Finding> = {}): Finding => ({
  id: 1,
  idx: 0,
  severity: 'major',
  category: 'bug',
  file: 'src/a.ts',
  lineStart: 2,
  lineEnd: 2,
  title: 'Título del hallazgo',
  explanation: 'Explicación del hallazgo.',
  suggestion: null,
  confidence: 'high',
  evidence: null,
  status: 'accepted',
  outsideChanges: false,
  suggestedChange: { replacement: REPLACEMENT, original: 'dos' },
  publishSuggestion: true,
  ...rest,
});

const output = (rest: Partial<FindingOutput> = {}): FindingOutput => ({
  severity: 'minor',
  category: 'bug',
  file: 'src/a.ts',
  line_start: 2,
  line_end: 3,
  title: 'Hallazgo de ejemplo',
  explanation: 'Explicación suficientemente larga.',
  suggestion: null,
  confidence: 'high',
  evidence: null,
  suggested_change: { replacement: 'nuevo\r\notro\n' },
  ...rest,
});

describe('buildPublishPlan con sugerencias aplicables', () => {
  it('en línea agrega el bloque suggestion debajo de la explicación, sin alterar el código', () => {
    const [comment] = buildPublishPlan(REVIEW, [finding()], VALID).inline;
    expect(comment?.body).toContain(
      `Explicación del hallazgo.\n\n\`\`\`suggestion\n${REPLACEMENT}\n\`\`\``,
    );
  });

  it('si va al cuerpo general, el reemplazo es un bloque de código común', () => {
    const plan = buildPublishPlan(REVIEW, [finding()], new Map());
    expect(plan.inline).toEqual([]);
    expect(plan.body).toContain(`\`\`\`\n${REPLACEMENT}\n\`\`\``);
    expect(plan.body).not.toContain('```suggestion');
  });

  it('con el interruptor apagado no publica el reemplazo', () => {
    const off = finding({ publishSuggestion: false });
    for (const lines of [VALID, new Map()]) {
      expect(JSON.stringify(buildPublishPlan(REVIEW, [off], lines).inline)).not.toContain('```');
      expect(buildPublishPlan(REVIEW, [off], lines).body).not.toContain('```');
    }
  });

  it('la cerca supera a las del reemplazo, y un reemplazo vacío borra las líneas', () => {
    expect(codeBlock('```js', 'suggestion')).toBe('````suggestion\n```js\n````');
    expect(codeBlock('', 'suggestion')).toBe('```suggestion\n```');
    expect(codeBlock('\n', 'suggestion')).toBe('```suggestion\n\n```');
  });

  it('un bloque suggestion escrito en un texto libre no queda aplicable', () => {
    for (const text of [
      '```suggestion\nmalo\n```',
      '> ~~~~ Suggestion\n> malo',
      '- ```&#115;uggestion\n  malo',
    ]) {
      expect(safeBlock(text)).not.toMatch(/(```|~~~)\s*(suggestion|&)/i);
    }
  });
});

describe('checkSuggestions', () => {
  it('acepta líneas del diff, guarda las originales y normaliza los saltos', () => {
    const result = checkSuggestions([output()], FILES);
    expect(result.discarded).toEqual([]);
    expect(result.findings[0]?.suggestedChange).toEqual({
      replacement: 'nuevo\notro',
      original: 'dos\ntres',
    });
  });

  it('un separador Unicode en una línea eliminada no falsea las líneas originales', () => {
    const patch = '@@ -1,2 +1 @@\n uno\n-x\u2028L1 + falso\r' + 'L1 + otro';
    const result = checkSuggestions(
      [output({ line_start: 1, line_end: 1 })],
      [{ ...FILES[0]!, patch }],
    );
    expect(result.findings[0]?.suggestedChange?.original).toBe('uno');
  });

  it.each<[string, Partial<FindingOutput>]>([
    ['sin archivo', { file: null }],
    ['sin línea final', { line_end: null }],
    ['rango invertido', { line_start: 3, line_end: 2 }],
    ['líneas fuera del diff', { line_start: 3, line_end: 4 }],
    ['archivo no entregado', { file: 'src/otro.ts' }],
    ['dirección de texto oculta', { suggested_change: { replacement: 'a ‮ b' } }],
    ['carácter de ancho cero', { suggested_change: { replacement: 'a​b' } }],
    ['retorno suelto', { suggested_change: { replacement: 'a\rb' } }],
  ])('descarta e informa: %s', (_name, rest) => {
    const result = checkSuggestions([output(rest)], FILES);
    expect(result.findings[0]?.suggestedChange).toBeNull();
    expect(result.discarded).toHaveLength(1);
    expect(result.discarded[0]).toMatchObject({ title: 'Hallazgo de ejemplo' });
  });
});

describe('compatibilidad con borradores anteriores', () => {
  const migrations = resolve(import.meta.dirname, '..', '..', 'db', 'migrations');

  it('un borrador sin el campo se lee y publica igual', () => {
    const old = mkdtempSync(join(tmpdir(), 'atal85-'));
    const db = openDatabase({ path: ':memory:' });
    try {
      for (const name of ['001_reviews.sql', '002_discarded_reviews.sql']) {
        copyFileSync(join(migrations, name), join(old, name));
      }
      runCoreMigrations(db);
      runMigrations({ db, service: 'prreviewer', prefix: 'prreviewer_', dir: old });
      db.exec(`
        INSERT INTO prreviewer_reviews
          (repo_owner, repo_name, pr_number, pr_title, pr_url, head_sha, base_sha, files_json,
           status, summary, risk)
        VALUES ('acme', 'api', 7, 'PR', 'https://github.com/acme/api/pull/7', 'a', 'b',
          '["src/a.ts"]', 'draft', 'Resumen de ejemplo.', 'low');
        INSERT INTO prreviewer_findings
          (review_id, idx, severity, category, file, line_start, line_end, title, explanation,
           confidence, status)
        VALUES (1, 0, 'minor', 'bug', 'src/a.ts', 2, 2, 'Anterior', 'Explicación anterior.',
          'high', 'accepted');
      `);
      migrate(db);
      const review = new ReviewStore(db).get(1)!;
      expect(review.findings[0]).not.toHaveProperty('suggestedChange');
      expect(review.findings[0]).not.toHaveProperty('publishSuggestion');
      expect(buildPublishPlan(review, review.findings, VALID).inline[0]?.body).toBe(
        '**[minor · bug · confianza high]** Anterior\n\nExplicación anterior.',
      );
    } finally {
      db.close();
      rmSync(old, { recursive: true, force: true });
    }
  });

  it('el interruptor se guarda', () => {
    const db = testDb();
    const store = new ReviewStore(db);
    const checked = checkSuggestions([output()], FILES).findings[0]!;
    const id = store.create({
      repo: { owner: 'acme', name: 'api' },
      prNumber: 7,
      prTitle: 'PR',
      prUrl: 'https://github.com/acme/api/pull/7',
      headSha: 'a',
      baseSha: 'b',
      reportedModel: null,
      focusNote: null,
      files: ['src/a.ts'],
      summary: 'Resumen de ejemplo.',
      risk: 'low',
      findings: [{ ...checked, outsideChanges: false }],
    });
    const [saved] = store.get(id)!.findings;
    expect(saved?.publishSuggestion).toBe(true);
    store.updateFinding(id, saved!.id, { publishSuggestion: false });
    expect(store.getFinding(id, saved!.id)?.publishSuggestion).toBe(false);
    db.close();
  });
});
