import { closing, lexJs, lexPy, skipSpaces, type Lexed } from './lexer.js';
import type { IdMatcher } from './pattern.js';
import { merge } from './sources.js';
import type { Extraction } from './types.js';

/**
 * Pruebas: se lee el archivo como texto (nunca se ejecuta) y solo se busca en los nombres de
 * suites y casos, en los comentarios y en las etiquetas. Lo demás (datos, fixtures, código)
 * queda afuera para no tomar IDs que la prueba usa como dato. Strings y comentarios se separan
 * del código antes de buscar, así un `//` o un `#` dentro de un string no se toma por comentario.
 */

/**
 * `describe(`, `it.only(`, `test.each(…)(`: el nombre es el primer argumento. No vale si va
 * después de un punto (`regex.test('…')` es un método, no una prueba).
 */
const JS_CALLEE =
  /(?<!(?:[\w$]|\.\s*))\b(?:describe|context|suite|it|test|bench)\b((?:\s*\.\s*[A-Za-z_$][\w$]*)*)/g;
/** `tag: '@DEMO-1'`, `tags: ['DEMO-1']` (Playwright y similares). */
const JS_TAGS = /(?<![\w$])tags?\s*[:=]\s*/g;
/** Un decorador al comienzo de una línea (Python) o en el código (TypeScript). */
const PY_DECORATOR = /^[ \t]*@([A-Za-z_][\w.]*)/gm;
const JS_DECORATOR = /@([A-Za-z_$][\w$.]*)/g;
/**
 * Decoradores que son etiquetas: `@pytest.mark.issue(…)`, `@allure.link(…)`, `@Tag(…)`. Otros,
 * como `@pytest.mark.parametrize(…)`, llevan datos de la prueba y no se leen.
 */
const TAG_DECORATORS = new Set([
  'issue',
  'issues',
  'jira',
  'ticket',
  'tag',
  'tags',
  'story',
  'stories',
  'epic',
  'feature',
  'requirement',
  'requirements',
  'link',
  'links',
  'testcase',
  'test_case',
]);
const PY_DEF = /^[ \t]*(?:async[ \t]+)?def[ \t]+(test\w*)/gm;
const PY_CLASS = /^[ \t]*class[ \t]+(Test\w*)/gm;

/** Texto en el que se busca y dónde empieza en el archivo. */
interface Segment {
  offset: number;
  text: string;
  /** Nombre de una prueba en Python: `_` vale como separador. */
  underscore?: boolean;
}

interface LineSegment {
  line: number;
  text: string;
  underscore?: boolean;
}

const isTagDecorator = (name: string) =>
  TAG_DECORATORS.has(name.slice(name.lastIndexOf('.') + 1).toLowerCase());

/** El decorador desde `@` hasta el paréntesis que cierra sus argumentos, si los tiene. */
function decorator(src: string, masked: string, at: number, nameEnd: number): Segment {
  const open = skipSpaces(masked, nameEnd);
  const end = masked[open] === '(' ? closing(masked, open) + 1 : nameEnd;
  return { offset: at, text: src.slice(at, end) };
}

function commentSegments(src: string, { comments }: Lexed): Segment[] {
  return comments.map(({ start, end }) => ({ offset: start, text: src.slice(start, end) }));
}

/** JavaScript y TypeScript (y cualquier archivo que no sea `.py`). */
function jsSegments(src: string): Segment[] {
  const lexed = lexJs(src);
  const { masked, strings } = lexed;
  const segments = commentSegments(src, lexed);
  const contentOf = (at: number): Segment | null => {
    const token = strings.get(at);
    return token
      ? { offset: token.contentStart, text: src.slice(token.contentStart, token.contentEnd) }
      : null;
  };

  for (const match of masked.matchAll(JS_CALLEE)) {
    let at = match.index + match[0].length;
    const members = match[1]!.split('.').map((member) => member.trim());
    if (members.includes('each')) {
      // `it.each([…])('nombre %s', …)` o `it.each`tabla`('nombre', …)`: el nombre va en la
      // segunda llamada.
      at = skipSpaces(masked, at);
      const table = strings.get(at);
      if (masked[at] === '(') at = closing(masked, at) + 1;
      else if (table) at = table.end;
      else continue;
    }
    at = skipSpaces(masked, at);
    if (masked[at] !== '(') continue;
    const name = contentOf(skipSpaces(masked, at + 1));
    if (name) segments.push(name);
  }

  for (const match of masked.matchAll(JS_TAGS)) {
    const at = match.index + match[0].length;
    const value = contentOf(at);
    if (value) segments.push(value);
    else if (masked[at] === '[') {
      segments.push({ offset: at, text: src.slice(at, closing(masked, at) + 1) });
    }
  }

  for (const match of masked.matchAll(JS_DECORATOR)) {
    if (!isTagDecorator(match[1]!)) continue;
    segments.push(decorator(src, masked, match.index, match.index + match[0].length));
  }
  return segments;
}

/**
 * Si un string de Python abre una sentencia (docstring): solo espacios antes en su línea, fuera
 * de paréntesis y sin una línea anterior que continúe con `\`.
 */
function opensStatement(masked: string, depth: number, start: number): boolean {
  if (depth > 0) return false;
  const lineStart = masked.lastIndexOf('\n', start - 1) + 1;
  if (masked.slice(lineStart, start).trim() !== '') return false;
  return !masked.slice(0, lineStart).trimEnd().endsWith('\\');
}

/** Python: nombres de `test_*` y `Test*`, comentarios, docstrings y decoradores de etiqueta. */
function pySegments(src: string): Segment[] {
  const lexed = lexPy(src);
  const { masked, strings } = lexed;
  const segments = commentSegments(src, lexed);

  // Profundidad de paréntesis al comienzo de cada string, recorriendo el código una sola vez.
  let depth = 0;
  let cursor = 0;
  for (const start of [...strings.keys()].sort((a, b) => a - b)) {
    for (; cursor < start; cursor += 1) {
      const char = masked[cursor]!;
      if ('([{'.includes(char)) depth += 1;
      else if (')]}'.includes(char) && depth > 0) depth -= 1;
    }
    const token = strings.get(start)!;
    if (token.triple && opensStatement(masked, depth, start)) {
      segments.push({
        offset: token.contentStart,
        text: src.slice(token.contentStart, token.contentEnd),
      });
    }
  }

  for (const regex of [PY_DEF, PY_CLASS]) {
    for (const match of masked.matchAll(regex)) {
      const name = match[1]!;
      const offset = match.index + match[0].length - name.length;
      segments.push({ offset, text: name, underscore: true });
    }
  }

  for (const match of masked.matchAll(PY_DECORATOR)) {
    if (!isTagDecorator(match[1]!)) continue;
    const at = masked.indexOf('@', match.index);
    segments.push(decorator(src, masked, at, match.index + match[0].length));
  }
  return segments;
}

/** Cada línea de cada segmento por separado, con su número de línea (desde 1), en orden. */
function byLine(src: string, segments: Segment[]): LineSegment[] {
  const lineStarts = [0];
  for (let i = 0; i < src.length; i += 1) if (src[i] === '\n') lineStarts.push(i + 1);
  const lineOf = (offset: number) => {
    let low = 0;
    let high = lineStarts.length - 1;
    while (low < high) {
      const mid = (low + high + 1) >> 1;
      if (lineStarts[mid]! <= offset) low = mid;
      else high = mid - 1;
    }
    return low + 1;
  };

  return [...segments]
    .sort((a, b) => a.offset - b.offset)
    .flatMap(({ offset, text, underscore }) => {
      let at = offset;
      return text.split('\n').map((part) => {
        const piece: LineSegment = { line: lineOf(at), text: part.replace(/\r$/, '') };
        if (underscore) piece.underscore = true;
        at += part.length + 1;
        return piece;
      });
    });
}

/** Referencias en un archivo de prueba; la ubicación es `ruta:línea`. */
export function extractFromTestFile(matcher: IdMatcher, path: string, content: string): Extraction {
  const segments = path.endsWith('.py') ? pySegments(content) : jsSegments(content);
  const found = merge(
    byLine(content, segments).map(({ line, text, underscore }) =>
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
