/**
 * Lectura del código fuente de una prueba sin ejecutarlo: separa strings y comentarios del
 * código. `masked` tiene el mismo largo que el texto original, con el interior de cada string y
 * cada comentario cambiado por espacios (se conservan los saltos de línea y las comillas), para
 * buscar construcciones del lenguaje sin que lo que hay dentro de un string las imite.
 */
export interface Lexed {
  masked: string;
  /** Inicio de cada string (en la comilla, o en el prefijo `r`, `f`… de Python) → su fin. */
  strings: Map<number, StringToken>;
  comments: Span[];
}

/** `[start, end)` sobre el texto original. */
export interface Span {
  start: number;
  end: number;
}

export interface StringToken extends Span {
  /** Dónde empieza y termina el contenido, sin comillas ni prefijo. */
  contentStart: number;
  contentEnd: number;
  /** Comilla triple de Python. */
  triple: boolean;
}

/** Palabras tras las que una `/` abre una expresión regular y no es una división. */
const REGEX_AFTER_WORD = new Set([
  'return',
  'typeof',
  'case',
  'in',
  'of',
  'delete',
  'void',
  'throw',
  'new',
  'else',
  'do',
  'yield',
  'await',
]);
const REGEX_AFTER_CHAR = '(,=:[!&|?{};~^*%+-<>';
const WORD = /[\w$]/;

class Masker {
  readonly chars: string[];
  readonly strings = new Map<number, StringToken>();
  readonly comments: Span[] = [];

  constructor(readonly src: string) {
    this.chars = src.split('');
  }

  blank(start: number, end: number) {
    for (let i = start; i < end; i += 1) {
      if (this.chars[i] !== '\n' && this.chars[i] !== '\r') this.chars[i] = ' ';
    }
  }

  comment(start: number, end: number) {
    this.comments.push({ start, end });
    this.blank(start, end);
  }

  string(token: StringToken) {
    this.strings.set(token.start, token);
    this.blank(token.contentStart, token.contentEnd);
  }

  result(): Lexed {
    return { masked: this.chars.join(''), strings: this.strings, comments: this.comments };
  }
}

/** Fin de un string de una línea que empieza en `start` (la comilla); `null` si no se cierra. */
function quoted(src: string, start: number, quote: string): { end: number; closed: boolean } {
  let i = start + 1;
  while (i < src.length) {
    const char = src[i];
    if (char === '\\') i += 2;
    else if (char === quote) return { end: i + 1, closed: true };
    else if (char === '\n') return { end: i, closed: false };
    else i += 1;
  }
  return { end: src.length, closed: false };
}

/** JavaScript y TypeScript: strings con `'`, `"` y `` ` `` (con `${}`), comentarios y regex. */
export function lexJs(src: string): Lexed {
  const out = new Masker(src);
  let prev = '';
  let prevWord = '';

  const regexAllowed = () =>
    prev === '' ||
    REGEX_AFTER_CHAR.includes(prev) ||
    (prev === 'w' && REGEX_AFTER_WORD.has(prevWord));

  /** Fin de una regex que empieza en `start`, o `-1` si no lo es (no cierra en la línea). */
  const regex = (start: number): number => {
    let inClass = false;
    let i = start + 1;
    while (i < src.length) {
      const char = src[i]!;
      if (char === '\n') return -1;
      if (char === '\\') {
        i += 2;
        continue;
      }
      if (char === '[') inClass = true;
      else if (char === ']') inClass = false;
      else if (char === '/' && !inClass) {
        i += 1;
        while (i < src.length && /[a-z]/i.test(src[i]!)) i += 1;
        return i;
      }
      i += 1;
    }
    return -1;
  };

  /** Un template literal desde su `` ` ``; las interpolaciones se leen como código. */
  const template = (start: number): number => {
    let i = start + 1;
    while (i < src.length) {
      const char = src[i];
      if (char === '\\') i += 2;
      else if (char === '`') return i + 1;
      else if (char === '$' && src[i + 1] === '{') i = code(i + 2, true);
      else i += 1;
    }
    return src.length;
  };

  /** Código desde `start`; dentro de `${}` termina en la llave que lo cierra. */
  function code(start: number, interpolation: boolean): number {
    let depth = 0;
    let i = start;
    while (i < src.length) {
      const char = src[i]!;
      const next = src[i + 1];
      if (char === '/' && next === '/') {
        const newline = src.indexOf('\n', i);
        const end = newline === -1 ? src.length : newline;
        out.comment(i, end);
        i = end;
        continue;
      }
      if (char === '/' && next === '*') {
        const close = src.indexOf('*/', i + 2);
        const end = close === -1 ? src.length : close + 2;
        out.comment(i, end);
        i = end;
        continue;
      }
      if (char === '"' || char === "'") {
        const { end, closed } = quoted(src, i, char);
        out.string({
          start: i,
          end,
          contentStart: i + 1,
          contentEnd: closed ? end - 1 : end,
          triple: false,
        });
        prev = 'w';
        prevWord = '';
        i = end;
        continue;
      }
      if (char === '`') {
        const end = template(i);
        const closed = src[end - 1] === '`' && end - 1 > i;
        out.string({
          start: i,
          end,
          contentStart: i + 1,
          contentEnd: closed ? end - 1 : end,
          triple: false,
        });
        prev = 'w';
        prevWord = '';
        i = end;
        continue;
      }
      if (char === '/' && regexAllowed()) {
        const end = regex(i);
        if (end !== -1) {
          out.blank(i + 1, end);
          prev = 'w';
          prevWord = '';
          i = end;
          continue;
        }
      }
      if (interpolation) {
        if (char === '{') depth += 1;
        else if (char === '}') {
          if (depth === 0) return i + 1;
          depth -= 1;
        }
      }
      if (WORD.test(char)) {
        let end = i + 1;
        while (end < src.length && WORD.test(src[end]!)) end += 1;
        prev = 'w';
        prevWord = src.slice(i, end);
        i = end;
        continue;
      }
      if (!/\s/.test(char)) prev = char;
      i += 1;
    }
    return src.length;
  }

  code(0, false);
  return out.result();
}

/** Python: strings (con prefijo y comillas triples) y comentarios `#`. */
export function lexPy(src: string): Lexed {
  const out = new Masker(src);
  let i = 0;
  while (i < src.length) {
    const char = src[i]!;
    if (char === '#') {
      const newline = src.indexOf('\n', i);
      const end = newline === -1 ? src.length : newline;
      out.comment(i, end);
      i = end;
      continue;
    }
    // Un prefijo (`r`, `f`, `rb`…) es parte del string si no está pegado a otro nombre.
    const prefix = /^[rRbBuUfF]{0,2}(?=['"])/.exec(src.slice(i, i + 3));
    const startsName = i === 0 || !/[\w]/.test(src[i - 1]!);
    if (prefix && (prefix[0].length === 0 || startsName)) {
      const quoteAt = i + prefix[0].length;
      const quote = src[quoteAt]!;
      const triple = src.startsWith(quote.repeat(3), quoteAt);
      let end: number;
      let contentEnd: number;
      if (triple) {
        let j = quoteAt + 3;
        let close = -1;
        while (j < src.length) {
          if (src[j] === '\\') j += 2;
          else if (src.startsWith(quote.repeat(3), j)) {
            close = j;
            break;
          } else j += 1;
        }
        end = close === -1 ? src.length : close + 3;
        contentEnd = close === -1 ? src.length : close;
      } else {
        const found = quoted(src, quoteAt, quote);
        end = found.end;
        contentEnd = found.closed ? end - 1 : end;
      }
      out.string({ start: i, end, contentStart: quoteAt + (triple ? 3 : 1), contentEnd, triple });
      i = end;
      continue;
    }
    if (/\w/.test(char)) {
      // Nombres enteros: la `r` final de `bar"…"` no es un prefijo.
      while (i < src.length && /\w/.test(src[i]!)) i += 1;
      continue;
    }
    i += 1;
  }
  return out.result();
}

/** Posición del paréntesis o corchete que cierra el de `open` (en `masked`), o el final. */
export function closing(masked: string, open: number): number {
  const pairs: Record<string, string> = { '(': ')', '[': ']', '{': '}' };
  const stack: string[] = [];
  for (let i = open; i < masked.length; i += 1) {
    const char = masked[i]!;
    if (pairs[char]) stack.push(pairs[char]);
    else if (char === stack[stack.length - 1]) {
      stack.pop();
      if (stack.length === 0) return i;
    }
  }
  return masked.length - 1;
}

/** Primera posición desde `from` que no es espacio. */
export function skipSpaces(text: string, from: number): number {
  let i = from;
  while (i < text.length && /\s/.test(text[i]!)) i += 1;
  return i;
}
