import { markdownToAdf } from 'marklassian';
import { AppError } from '../lib/errors.js';
import { adfToMarkdown, UNSUPPORTED } from './adf.js';

/**
 * Markdown → ADF para escribir descripciones en Jira. Es el único archivo que importa
 * `marklassian`. El texto viene de un tercero, y la librería deja pasar cosas que no queremos:
 * un bloque `<adf>` se copia tal cual (nodos `extension`), los enlaces `javascript:` no se
 * filtran y las imágenes se vuelven `media` externo. Por eso el resultado pasa por una lista
 * blanca de nodos y marcas; lo demás se reemplaza por `[contenido no soportado]`, como en la
 * lectura (`adf.ts`).
 */

/** Jira limita la descripción a 32.767 caracteres. */
export const MAX_DESCRIPTION_CHARS = 32_000;
const MAX_DEPTH = 30;

export interface AdfDoc {
  version: 1;
  type: 'doc';
  content: AdfNode[];
}

export interface AdfNode {
  type: string;
  attrs?: Record<string, unknown>;
  content?: AdfNode[];
  marks?: { type: string; attrs?: { href: string } }[];
  text?: string;
}

/** Bloques que puede tener un documento, una cita, un ítem de lista o una celda. */
const BLOCK_TYPES = new Set([
  'paragraph',
  'heading',
  'bulletList',
  'orderedList',
  'codeBlock',
  'blockquote',
  'table',
  'rule',
]);
const INLINE_CONTAINERS = new Set(['paragraph', 'heading']);
const STRUCTURE: Record<string, string[]> = {
  bulletList: ['listItem'],
  orderedList: ['listItem'],
  table: ['tableRow'],
  tableRow: ['tableCell', 'tableHeader'],
  codeBlock: ['text'],
};
const LEAVES = new Set(['rule', 'hardBreak']);
const MARKS = new Set(['strong', 'em', 'code', 'strike']);
const SAFE_HREF = /^(https?:|mailto:)/i;
const LANGUAGE = /^[\w+#.-]{1,50}$/;

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function cleanAttrs(type: string, attrs: unknown): Record<string, unknown> | undefined {
  const source = isObject(attrs) ? attrs : {};
  if (type === 'heading') {
    const level = Number(source.level);
    return { level: Number.isInteger(level) && level >= 1 && level <= 6 ? level : 1 };
  }
  if (type === 'orderedList') {
    const order = Number(source.order);
    return Number.isInteger(order) && order >= 1 && order <= 99_999 ? { order } : undefined;
  }
  if (type === 'codeBlock') {
    return typeof source.language === 'string' && LANGUAGE.test(source.language)
      ? { language: source.language }
      : undefined;
  }
  return undefined;
}

function cleanMarks(marks: unknown): AdfNode['marks'] {
  if (!Array.isArray(marks)) return undefined;
  const clean: NonNullable<AdfNode['marks']> = [];
  for (const mark of marks) {
    if (!isObject(mark) || typeof mark.type !== 'string') continue;
    if (MARKS.has(mark.type)) clean.push({ type: mark.type });
    else if (mark.type === 'link' && isObject(mark.attrs)) {
      const { href } = mark.attrs;
      if (typeof href === 'string' && SAFE_HREF.test(href)) {
        clean.push({ type: 'link', attrs: { href } });
      }
    }
  }
  return clean.length > 0 ? clean : undefined;
}

const unsupportedText = (): AdfNode => ({ type: 'text', text: UNSUPPORTED });

function cleanNode(value: unknown, parent: string, depth: number): AdfNode | null {
  if (depth > MAX_DEPTH) return null;
  const node = isObject(value) ? value : {};
  const type = typeof node.type === 'string' ? node.type : '';
  const inlineParent = INLINE_CONTAINERS.has(parent) || parent === 'codeBlock';
  const structure = STRUCTURE[parent];

  if (type === 'text') {
    if (!inlineParent || typeof node.text !== 'string' || node.text === '') return null;
    const marks = parent === 'codeBlock' ? undefined : cleanMarks(node.marks);
    return { type: 'text', text: node.text, ...(marks ? { marks } : {}) };
  }
  if (inlineParent) {
    if (type === 'hardBreak' && parent !== 'codeBlock') return { type: 'hardBreak' };
    return parent === 'codeBlock' ? null : unsupportedText();
  }
  const accepted = structure ? structure.includes(type) : BLOCK_TYPES.has(type);
  if (!accepted) {
    // Un bloque desconocido (extensión, medios…) se marca como no soportado y no se copia.
    return structure ? null : paragraphOf(UNSUPPORTED);
  }
  if (LEAVES.has(type)) return { type };
  const attrs = cleanAttrs(type, node.attrs);
  const children = Array.isArray(node.content) ? node.content : [];
  const content = children
    .map((child) => cleanNode(child, type, depth + 1))
    .filter((child): child is AdfNode => child !== null);
  if (content.length === 0 && type !== 'paragraph') return null;
  return { type, ...(attrs ? { attrs } : {}), ...(content.length > 0 ? { content } : {}) };
}

function paragraphOf(text: string): AdfNode {
  return { type: 'paragraph', content: [{ type: 'text', text }] };
}

/** Deja en un documento ADF solo lo permitido. Sin contenido queda `null`. */
export function sanitizeAdf(doc: unknown): AdfDoc | null {
  const content = isObject(doc) && Array.isArray(doc.content) ? doc.content : [];
  const clean = content
    .map((child) => cleanNode(child, 'doc', 1))
    .filter((child): child is AdfNode => child !== null);
  return clean.length > 0 ? { version: 1, type: 'doc', content: clean } : null;
}

/** Una casilla (`[ ]`, `[x]`) al empezar un ítem de lista, también numerada o dentro de una cita. */
const CHECKBOX = /^([ \t>]*(?:[-*+]|\d{1,9}[.)])[ \t]+)\[([ xX])\](?=\s|$)/gm;
/** Ocupan el lugar de los corchetes mientras se convierte (uso privado de Unicode). */
const OPEN = '\uE000';
const CLOSE = '\uE001';

/**
 * Las casillas van a Jira como viñetas con el `[ ]` escrito: `marklassian` las vuelve un
 * `taskList`, que no se admite, y en listas anidadas o mezcladas pierde la marca.
 */
function toAdf(markdown: string): unknown {
  const hidden = markdown.replace(CHECKBOX, `$1${OPEN}$2${CLOSE}`);
  const adf = JSON.stringify(markdownToAdf(hidden));
  return JSON.parse(adf.replaceAll(OPEN, '[').replaceAll(CLOSE, ']')) as unknown;
}

/**
 * Descripción en Markdown a ADF seguro. Vacía (solo espacios) da `null`, que en Jira es «sin
 * descripción». Un texto demasiado largo o que la librería no pueda convertir falla con
 * `JIRA_WRITE_INVALID`.
 */
export function markdownToSafeAdf(markdown: string): AdfDoc | null {
  if (markdown.length > MAX_DESCRIPTION_CHARS) {
    throw new AppError(
      'JIRA_WRITE_INVALID',
      `La descripción supera los ${MAX_DESCRIPTION_CHARS} caracteres que admite Jira.`,
      400,
    );
  }
  if (markdown.trim() === '') return null;
  let adf: unknown;
  try {
    adf = toAdf(markdown);
  } catch {
    throw new AppError(
      'JIRA_WRITE_INVALID',
      'No se pudo convertir la descripción a un formato que Jira acepte.',
      400,
    );
  }
  return sanitizeAdf(adf);
}

/** Atributos que Jira agrega solo o que no cambian el contenido (identificadores, anchos). */
const IGNORED_ATTRS = new Set([
  'localId',
  'colwidth',
  'width',
  'layout',
  'displayMode',
  'isNumberColumnEnabled',
]);
/** Valores que significan lo mismo que no poner el atributo. */
const DEFAULT_ATTRS: Record<string, unknown> = {
  colspan: 1,
  rowspan: 1,
  order: 1,
  language: 'text',
};

const byKey = ([a]: [string, unknown], [b]: [string, unknown]) => a.localeCompare(b);

/** El documento reducido a lo que importa, para comparar dos versiones. */
function canonical(node: unknown, depth = 0): unknown {
  if (!isObject(node) || depth > MAX_DEPTH) return node;
  const attrs = Object.entries(isObject(node.attrs) ? node.attrs : {})
    .filter(([key, value]) => !IGNORED_ATTRS.has(key) && value !== null)
    .filter(([key, value]) => DEFAULT_ATTRS[key] !== value)
    .sort(byKey);
  const marks = (Array.isArray(node.marks) ? node.marks : [])
    .map((mark) => JSON.stringify(canonical(mark, depth + 1)))
    .sort();
  const content: Record<string, unknown>[] = [];
  for (const child of Array.isArray(node.content) ? node.content : []) {
    const next = canonical(child, depth + 1) as Record<string, unknown>;
    // Los párrafos vacíos no se conservan en Markdown y no llevan información.
    if (next.type === 'paragraph' && !next.content) continue;
    // El texto escapado vuelve partido en varios nodos con las mismas marcas.
    const last = content.at(-1);
    if (
      last?.type === 'text' &&
      next.type === 'text' &&
      String(last.marks) === String(next.marks)
    ) {
      last.text = `${String(last.text)}${String(next.text)}`;
    } else content.push(next);
  }
  return {
    type: node.type,
    ...(typeof node.text === 'string' ? { text: node.text } : {}),
    ...(attrs.length > 0 ? { attrs } : {}),
    ...(marks.length > 0 ? { marks } : {}),
    ...(content.length > 0 ? { content } : {}),
  };
}

/**
 * Si guardar la descripción tal como se la lee cambiaría el documento de Jira. En vez de listar
 * los formatos que se pierden (siempre faltaría alguno), la convierte a Markdown y de vuelta y
 * compara. Ante la duda, se pierde.
 */
export function losesFormat(doc: unknown): boolean {
  if (!isObject(doc) || doc.type !== 'doc') return false;
  let rewritten: unknown;
  try {
    rewritten = markdownToSafeAdf(adfToMarkdown(doc) ?? '') ?? { type: 'doc' };
  } catch {
    return true;
  }
  return JSON.stringify(canonical(doc)) !== JSON.stringify(canonical(rewritten));
}
