import { Confidence, Severity } from '@atalaya/contracts';
import type { CheckedFinding } from './suggestions.js';

export type PreparedFinding = CheckedFinding & { outsideChanges: boolean };

/** El orden de los enums es el del informe: de critical a nit y de high a low. */
const severityRank = (finding: CheckedFinding) => Severity.options.indexOf(finding.severity);
const confidenceRank = (finding: CheckedFinding) => Confidence.options.indexOf(finding.confidence);

function normalizeLines(finding: CheckedFinding): CheckedFinding {
  if (finding.file === null) return { ...finding, line_start: null, line_end: null };
  const start = finding.line_start ?? finding.line_end;
  let end = finding.line_end;
  if (start !== null && end !== null && end < start) end = start;
  return { ...finding, line_start: start, line_end: end };
}

/**
 * Ajusta los hallazgos antes de guardarlos. Uno que señala un archivo que no se entregó no se
 * descarta: queda marcado como posible inconveniente. Devuelve la lista en el orden del informe.
 */
export function prepareFindings(
  findings: CheckedFinding[],
  includedFiles: ReadonlySet<string>,
): PreparedFinding[] {
  return findings
    .map((finding) => {
      const normalized = normalizeLines(finding);
      return {
        ...normalized,
        outsideChanges: normalized.file !== null && !includedFiles.has(normalized.file),
      };
    })
    .sort((a, b) => severityRank(a) - severityRank(b) || confidenceRank(a) - confidenceRank(b));
}
