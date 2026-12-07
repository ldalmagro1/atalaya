import type { Finding, PublishInlineComment, PublishPlan, ReviewSummary } from '@atalaya/contracts';
import { codeBlock, safeBlock, safeLine } from './publishMarkdown.js';

export type PublishedReview = Pick<ReviewSummary, 'summary' | 'reportedModel' | 'headSha'>;

/** Líneas del archivo nuevo que admiten un comentario, por archivo (ver `annotatePatch`). */
export type ValidLinesByFile = ReadonlyMap<string, ReadonlySet<number>>;

const SHORT_SHA = 7;
const HEADING = '## Revisión asistida por IA';
const GENERAL_HEADING = '### Hallazgos generales';
const OUTSIDE_HEADING =
  '### Posibles inconvenientes\n\nSeñalan archivos que no se entregaron para revisar.';
const APPROVAL_NOTE = 'Borrador revisado y aprobado manualmente antes de publicarse.';

interface LineRange {
  start: number;
  end: number;
}

function lineRange({ lineStart, lineEnd }: Finding): LineRange | null {
  const start = lineStart ?? lineEnd;
  if (start === null) return null;
  return { start, end: Math.max(start, lineEnd ?? start) };
}

/** Todo el rango tiene que estar en el diff: así no cruza dos bloques, que GitHub rechaza. */
function isInDiff({ start, end }: LineRange, valid: ReadonlySet<number>): boolean {
  // La primera comparación evita recorrer un rango enorme.
  if (end - start >= valid.size) return false;
  for (let line = start; line <= end; line += 1) {
    if (!valid.has(line)) return false;
  }
  return true;
}

const label = (finding: Finding) =>
  `**[${finding.severity} · ${finding.category} · confianza ${finding.confidence}]** ${safeLine(finding.title)}`;

/** `info` es `suggestion` solo en un comentario en línea: fuera de él GitHub no la aplica. */
function details(finding: Finding, info = ''): string[] {
  const suggestion = finding.suggestion?.trim() ? [safeBlock(finding.suggestion)] : [];
  const { suggestedChange, publishSuggestion } = finding;
  const change =
    suggestedChange && publishSuggestion !== false
      ? [codeBlock(suggestedChange.replacement, info)]
      : [];
  return [safeBlock(finding.explanation), ...suggestion, ...change];
}

function inlineComment(
  finding: Finding,
  validLines: ValidLinesByFile,
): PublishInlineComment | null {
  if (finding.outsideChanges || finding.file === null) return null;
  const range = lineRange(finding);
  const valid = validLines.get(finding.file);
  if (!range || !valid || !isInDiff(range, valid)) return null;
  const multiline = range.end > range.start;
  return {
    path: finding.file,
    line: range.end,
    side: 'RIGHT',
    ...(multiline ? { start_line: range.start, start_side: 'RIGHT' as const } : {}),
    body: [label(finding), ...details(finding, 'suggestion')].join('\n\n'),
  };
}

/** `archivo:líneas` de un hallazgo que va en el cuerpo; `null` si no señala un archivo. */
function location(finding: Finding): string | null {
  if (finding.file === null) return null;
  const range = lineRange(finding);
  const lines = !range
    ? ''
    : range.end > range.start
      ? `:${range.start}-${range.end}`
      : `:${range.start}`;
  // Una comilla invertida en el nombre cerraría el código en línea.
  return `\`${safeLine(finding.file).replaceAll('`', "'")}${lines}\``;
}

function section(heading: string, findings: Finding[]): string[] {
  if (findings.length === 0) return [];
  const entries = findings.map((finding) => {
    const where = location(finding);
    return [label(finding), ...(where ? [where] : []), ...details(finding)].join('\n\n');
  });
  return [heading, ...entries];
}

function reviewBody(review: PublishedReview, general: Finding[]): string {
  const model = review.reportedModel ? safeLine(review.reportedModel) : 'no informado';
  return [
    HEADING,
    safeBlock(review.summary),
    ...section(
      GENERAL_HEADING,
      general.filter((finding) => !finding.outsideChanges),
    ),
    ...section(
      OUTSIDE_HEADING,
      general.filter((finding) => finding.outsideChanges),
    ),
    '---',
    `Modelo informado: ${model} · Commit revisado: \`${review.headSha.slice(0, SHORT_SHA)}\``,
    APPROVAL_NOTE,
  ].join('\n\n');
}

/**
 * Reparte los hallazgos aceptados entre comentarios en línea y el cuerpo del review. Sin líneas
 * válidas, todos van al cuerpo.
 */
export function buildPublishPlan(
  review: PublishedReview,
  findings: Finding[],
  validLinesByFile: ValidLinesByFile,
): PublishPlan {
  const accepted = findings.filter((finding) => finding.status === 'accepted');
  const inline: PublishInlineComment[] = [];
  const general: Finding[] = [];
  for (const finding of accepted) {
    const comment = inlineComment(finding, validLinesByFile);
    if (comment) inline.push(comment);
    else general.push(finding);
  }
  return {
    body: reviewBody(review, general),
    inline,
    general,
    counts: {
      accepted: accepted.length,
      inline: inline.length,
      general: general.length,
      outsideChanges: general.filter((finding) => finding.outsideChanges).length,
      invalidLines: general.filter(
        (finding) => !finding.outsideChanges && finding.file !== null && lineRange(finding),
      ).length,
    },
  };
}
