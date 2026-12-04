/** `@@ -a,b +c,d @@`; GitHub omite `,b` y `,d` cuando valen 1. Interesa `c`. */
const HUNK_HEADER = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/;

export interface AnnotatedPatch {
  /** El diff con cada línea del archivo nuevo marcada como `L{n}`. */
  text: string;
  /** Líneas del archivo nuevo que admiten un comentario en línea (lado `RIGHT`). */
  validNewLines: Set<number>;
}

/**
 * Numera el diff de un archivo. Las líneas agregadas y de contexto llevan su número en el archivo
 * nuevo; las eliminadas, ninguno. Los encabezados de hunk y `\ No newline at end of file` quedan
 * como están.
 */
export function annotatePatch(patch: string): AnnotatedPatch {
  const lines = patch.split('\n');
  if (lines.at(-1) === '') lines.pop();

  const validNewLines = new Set<number>();
  /** Número de la próxima línea del archivo nuevo; `null` antes del primer hunk. */
  let next: number | null = null;

  const annotated = lines.map((line) => {
    const header = HUNK_HEADER.exec(line);
    if (header) {
      next = Number(header[1]);
      return line;
    }
    if (next === null || line.startsWith('\\')) return line;
    if (line.startsWith('-')) return `     - ${line.slice(1)}`;
    const number: number = next;
    next += 1;
    validNewLines.add(number);
    const mark = line.startsWith('+') ? '+' : ' ';
    return `L${number} ${mark} ${line.slice(1)}`;
  });

  return { text: annotated.join('\n'), validNewLines };
}
