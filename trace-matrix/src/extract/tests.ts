import type { IdMatcher } from './pattern.js';
import { merge } from './sources.js';
import type { Extraction } from './types.js';

/**
 * Pruebas: se lee el archivo como texto (nunca se ejecuta) y solo se busca en los nombres de
 * suites y casos, en los comentarios y en las etiquetas. Lo demás (datos, fixtures, código)
 * queda afuera para no tomar IDs que la prueba usa como dato.
 */

/** `describe('…')`, `it.only("…")`, `test.skip(`…`)`: el nombre es el primer argumento. */
const JS_DECLARATION =
  /\b(?:describe|context|suite|it|test|bench)(?:\.[A-Za-z]+)*\s*\(\s*(['"`])((?:\\.|(?!\1)[^\\])*)\1/g;
/** `@issue ATAL-27`, `@pytest.mark.issue("ATAL-27")` o `tags: ['ATAL-27']`: toda la línea. */
const TAG = /(?:^|[\s(])@[A-Za-z_][\w.]*|\btags\s*[:=]/;
const PY_DEF = /^\s*(?:async\s+)?def\s+(test\w*)/;
const PY_CLASS = /^\s*class\s+(Test\w*)/;

/** Partes de una línea en las que se busca, con el número de línea (desde 1). */
interface Segment {
  line: number;
  text: string;
  /** Nombre de una prueba en Python: `_` vale como separador. */
  underscore?: boolean;
}

/** JavaScript y TypeScript (y cualquier archivo que no sea `.py`). */
function jsSegments(content: string): Segment[] {
  const segments: Segment[] = [];
  let inBlock = false;
  content.split(/\r?\n/).forEach((text, index) => {
    const line = index + 1;
    let code = text;
    if (inBlock) {
      const end = text.indexOf('*/');
      segments.push({ line, text: end === -1 ? text : text.slice(0, end) });
      if (end === -1) return;
      inBlock = false;
      code = text.slice(end + 2);
    }
    const lineComment = code.indexOf('//');
    const blockStart = code.indexOf('/*');
    if (lineComment !== -1 && (blockStart === -1 || lineComment < blockStart)) {
      segments.push({ line, text: code.slice(lineComment) });
      code = code.slice(0, lineComment);
    } else if (blockStart !== -1) {
      const end = code.indexOf('*/', blockStart + 2);
      segments.push({ line, text: code.slice(blockStart, end === -1 ? undefined : end) });
      if (end === -1) inBlock = true;
      code = code.slice(0, blockStart);
    }
    for (const match of code.matchAll(JS_DECLARATION)) segments.push({ line, text: match[2]! });
    if (TAG.test(code)) segments.push({ line, text: code });
  });
  return segments;
}

/** Python: nombres de `test_*` y `Test*`, comentarios, docstrings y decoradores. */
function pySegments(content: string): Segment[] {
  const segments: Segment[] = [];
  let docstring: string | null = null;
  content.split(/\r?\n/).forEach((text, index) => {
    const line = index + 1;
    if (docstring) {
      segments.push({ line, text });
      if (text.includes(docstring)) docstring = null;
      return;
    }
    const quote = /("""|''')/.exec(text);
    if (quote) {
      segments.push({ line, text: text.slice(quote.index) });
      const rest = text.slice(quote.index + 3);
      if (!rest.includes(quote[1]!)) docstring = quote[1]!;
      return;
    }
    const name = PY_DEF.exec(text)?.[1] ?? PY_CLASS.exec(text)?.[1];
    if (name) segments.push({ line, text: name, underscore: true });
    const comment = text.indexOf('#');
    if (comment !== -1) segments.push({ line, text: text.slice(comment) });
    if (TAG.test(text)) segments.push({ line, text });
  });
  return segments;
}

/** Referencias en un archivo de prueba; la ubicación es `ruta:línea`. */
export function extractFromTestFile(matcher: IdMatcher, path: string, content: string): Extraction {
  const segments = path.endsWith('.py') ? pySegments(content) : jsSegments(content);
  const found = merge(
    segments.map(({ line, text, underscore }) =>
      matcher.scan(text, `${path}:${line}`, { underscore }),
    ),
  );
  // Una misma key en una misma línea cuenta una vez (p. ej. un comentario con una etiqueta).
  const seen = new Set<string>();
  return {
    refs: found.refs.filter((ref) => {
      const id = `${ref.issueKey}@${ref.location}`;
      if (seen.has(id)) return false;
      seen.add(id);
      return true;
    }),
    similar: found.similar.filter((ref) => {
      const id = `~${ref.foundKey}@${ref.location}`;
      if (seen.has(id)) return false;
      seen.add(id);
      return true;
    }),
  };
}
