/** Una sección etiquetada del texto; si se corta, se cierra y se vuelve a abrir en la otra parte. */
export interface Block {
  open: string;
  /** Etiqueta con la que sigue en otra parte. */
  reopen: string;
  close: string;
  children: (Block | string)[];
}

const SECTION_NAMES =
  'repo_context|pr_metadata|pr_description|review_history|previous_review|changes_since_previous_review|user_focus|changed_files|file|diff|full_content_at_head|files_without_diff';
const SECTION_TAG = new RegExp(`<(\\s*/?\\s*)(?=(?:${SECTION_NAMES})(?![\\w-]))`, 'gi');

/**
 * Desarma en un texto de terceros lo que parezca una etiqueta de sección, para que no pueda
 * cerrar la suya ni hacerse pasar por una confiable.
 */
export function neutralize(text: string): string {
  return text.replace(SECTION_TAG, '‹$1');
}

/** Valor de un atributo entre comillas simples. */
export function attribute(value: string): string {
  return value.replace(/[&'"<>\r\n]/g, (char) => `&#${char.charCodeAt(0)};`);
}

export function block(name: string, children: (Block | string)[], attributes = ''): Block {
  return {
    open: `<${name}${attributes}>`,
    reopen: `<${name}${attributes} continued='true'>`,
    close: `</${name}>`,
    children,
  };
}

/** Corta una línea demasiado larga sin partir un par sustituto. */
function chop(line: string, size: number): string[] {
  const pieces: string[] = [];
  let rest = line;
  while (rest.length > size) {
    const end = /[\uD800-\uDBFF]/.test(rest.charAt(size - 1)) ? size - 1 : size;
    pieces.push(rest.slice(0, end));
    rest = rest.slice(end);
  }
  pieces.push(rest);
  return pieces;
}

/**
 * Reparte los bloques en partes de hasta `maxChars` caracteres, cortando entre líneas. Con
 * `Infinity` devuelve el texto entero.
 */
export function splitIntoParts(blocks: Block[], maxChars: number): string[] {
  const parts: string[] = [];
  const open: Block[] = [];
  let lines: string[] = [];
  let size = 0;
  /** Líneas con contenido de la parte en curso: evita cerrar una que solo reabre etiquetas. */
  let own = 0;

  const push = (line: string) => {
    lines.push(line);
    size += line.length + 1;
  };
  const closingSize = () => open.reduce((total, item) => total + item.close.length + 1, 0);

  const flush = () => {
    for (const item of [...open].reverse()) push(item.close);
    parts.push(lines.join('\n'));
    lines = [];
    size = 0;
    for (const item of open) push(item.reopen);
    own = 0;
  };

  const reserve = (needed: number) => {
    if (own > 0 && size + needed + closingSize() > maxChars) flush();
  };

  const write = (node: Block | string) => {
    if (typeof node === 'string') {
      const longest = Number.isFinite(maxChars) ? Math.max(1, Math.floor(maxChars / 2)) : Infinity;
      for (const text of node.split('\n')) {
        for (const piece of Number.isFinite(longest) ? chop(text, longest) : [text]) {
          reserve(piece.length + 1);
          push(piece);
          own += 1;
        }
      }
      return;
    }
    reserve(node.open.length + node.close.length + 2);
    push(node.open);
    open.push(node);
    node.children.forEach(write);
    open.pop();
    push(node.close);
    own += 1;
  };

  blocks.forEach(write);
  if (own > 0) parts.push(lines.join('\n'));
  return parts;
}

/** Largo del texto entero: lo que se compara con el umbral de aviso `MAX_INPUT_CHARS`. */
export function documentChars(blocks: Block[]): number {
  return splitIntoParts(blocks, Infinity)[0]?.length ?? 0;
}
