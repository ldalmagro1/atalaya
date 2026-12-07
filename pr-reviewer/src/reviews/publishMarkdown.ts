/**
 * Saneado del texto que se publica en GitHub. Viene de un modelo que leyó contenido de terceros:
 * no debe notificar a nadie, meter HTML ni tragarse lo que se escribe después.
 */

const ZERO_WIDTH_SPACE = '​';

/** `@` seguido de caracteres de usuario: sin el corte, GitHub notificaría a esa cuenta o equipo. */
const MENTION = /@(?=[A-Za-z0-9_-])/g;

/**
 * `<` que puede abrir HTML (etiqueta, cierre, comentario o declaración). Con el corte se ve como
 * texto, tanto fuera como dentro de un bloque de código, sin tener que distinguirlos.
 */
const HTML_OPEN = /<(?=[A-Za-z/!?])/g;

/** Apertura o cierre de un bloque de código sin sangría (hasta 3 espacios no cambian nada). */
const INDENTED_FENCE = /^ {1,3}(?=```|~~~)/;
const OPENING_FENCE = /^(?:(`{3,})[^`]*|(~{3,}).*)$/;
const CLOSING_FENCE = /^(`{3,}|~{3,})[ \t]*$/;

/**
 * Bloque `suggestion` escrito en un texto libre, también dentro de listas o citas y con el nombre
 * disfrazado con entidades: GitHub lo ofrecería para aplicar sin pasar por la validación.
 */
const SUGGESTION_FENCE = /(`{3,}|~{3,})[ \t]*(?:suggestion|[^\s`]*&#?[a-z0-9]+;[^\s`]*)/gi;

export function neutralizeText(text: string): string {
  return text
    .replace(SUGGESTION_FENCE, '$1text')
    .replace(MENTION, `@${ZERO_WIDTH_SPACE}`)
    .replace(HTML_OPEN, `<${ZERO_WIDTH_SPACE}`);
}

/** El bloque de código que quede abierto se cierra al final del texto. */
function closeFences(text: string): string {
  let open: string | null = null;
  const lines = text.split(/\r\n|\r|\n/).map((raw) => {
    // Sin la sangría, un bloque no puede quedar dentro de una lista y cerrarse de otra manera.
    const line = raw.replace(INDENTED_FENCE, '');
    if (open === null) {
      const match = OPENING_FENCE.exec(line);
      if (match) open = match[1] ?? match[2] ?? null;
    } else {
      const fence = CLOSING_FENCE.exec(line)?.[1];
      if (fence && fence[0] === open[0] && fence.length >= open.length) open = null;
    }
    return line;
  });
  if (open !== null) lines.push(open);
  return lines.join('\n');
}

/** Texto de varias líneas, listo para publicar como Markdown. */
export const safeBlock = (text: string): string => closeFences(neutralizeText(text.trim()));

/**
 * El reemplazo va tal cual, sin sanear, porque se aplica al código; dentro del bloque GitHub no
 * notifica ni interpreta HTML. La cerca es más larga que cualquiera que traiga.
 */
export function codeBlock(code: string, info = ''): string {
  const longest = Math.max(2, ...(code.match(/`+/g) ?? []).map((run) => run.length));
  const fence = '`'.repeat(longest + 1);
  const content = code === '' || code === '\n' ? code : `${code}\n`;
  return `${fence}${info}\n${content}${fence}`;
}

/** Texto que va dentro de una línea. */
export const safeLine = (text: string): string => neutralizeText(text.replace(/\s+/g, ' ').trim());
