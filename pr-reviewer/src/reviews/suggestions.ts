import type { FindingOutput } from '@atalaya/contracts';
import type { PullFile } from '@atalaya/core';
import { annotatePatch } from '../diff/annotate.js';

/**
 * Controles, caracteres invisibles o de dirección de texto y separadores de línea Unicode: el
 * reemplazo se aplica al código con un clic y no puede llevar nada que no se vea.
 */
const HIDDEN_CHARS = /(?![\t\n])[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u;

export interface DiscardedSuggestion {
  title: string;
  file: string | null;
  reason: string;
}

export type CheckedFinding = Omit<FindingOutput, 'suggested_change'> & {
  suggestedChange?: { replacement: string; original: string } | null;
};

/** Un salto de línea final no agrega una línea; solo `\n` es una línea en blanco. */
function normalizeReplacement(replacement: string): string {
  const text = replacement.replaceAll('\r\n', '\n');
  return text.length > 1 && text.endsWith('\n') ? text.slice(0, -1) : text;
}

/** El texto de cada línea del archivo nuevo, tomado de las marcas `L{n}` del diff anotado. */
function newLines(patch: string): Map<number, string> {
  // Solo `\n` separa filas: con la bandera `m`, un U+2028 o un `\r` del PR abriría una marca falsa.
  const rows = annotatePatch(patch).text.split('\n');
  return new Map(
    rows.flatMap((row) => {
      const marked = /^L(\d+) [+ ] ([\s\S]*)$/.exec(row);
      return marked ? [[Number(marked[1]), marked[2] ?? ''] as const] : [];
    }),
  );
}

/** Las líneas que se reemplazan, si todas están en el diff; si no, `null`. */
function originalLines(lines: ReadonlyMap<number, string>, start: number, end: number) {
  // La primera comparación evita recorrer un rango enorme.
  if (end < start || end - start >= lines.size) return null;
  const original: string[] = [];
  for (let line = start; line <= end; line += 1) {
    const text = lines.get(line);
    if (text === undefined) return null;
    original.push(text.replace(/\r$/, ''));
  }
  return original.join('\n');
}

/**
 * Deja la sugerencia aplicable solo en los hallazgos que señalan líneas del diff de un archivo
 * entregado. Las demás se descartan y se informan; el hallazgo se conserva.
 */
export function checkSuggestions(
  findings: FindingOutput[],
  includedFiles: PullFile[],
): { findings: CheckedFinding[]; discarded: DiscardedSuggestion[] } {
  const linesByFile = new Map(
    includedFiles.flatMap((file) =>
      file.patch ? [[file.filename, newLines(file.patch)] as const] : [],
    ),
  );
  const discarded: DiscardedSuggestion[] = [];

  const checked = findings.map(({ suggested_change: change, ...finding }): CheckedFinding => {
    if (!change) return { ...finding, suggestedChange: null };
    const discard = (reason: string): CheckedFinding => {
      discarded.push({ title: finding.title, file: finding.file, reason });
      return { ...finding, suggestedChange: null };
    };
    const { file, line_start: start, line_end: end } = finding;
    if (file === null || start === null || end === null) {
      return discard('Faltan file, line_start o line_end.');
    }
    const lines = linesByFile.get(file);
    const original = lines ? originalLines(lines, start, end) : null;
    if (original === null) return discard('Las líneas citadas no están en el diff entregado.');
    const replacement = normalizeReplacement(change.replacement);
    if (HIDDEN_CHARS.test(replacement)) {
      return discard('El reemplazo tiene caracteres invisibles o de control.');
    }
    return { ...finding, suggestedChange: { replacement, original } };
  });

  return { findings: checked, discarded };
}
