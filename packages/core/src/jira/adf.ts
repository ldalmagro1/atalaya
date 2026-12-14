/**
 * Conversor de ADF (formato de documento de Jira) a Markdown. El contenido es de un tercero:
 * solo produce texto, nunca HTML, y lo desconocido se reemplaza por una marca.
 */

export const UNSUPPORTED = '[contenido no soportado]';
const MAX_DEPTH = 30;

interface AdfNode {
  type?: unknown;
  text?: unknown;
  attrs?: unknown;
  marks?: unknown;
  content?: unknown;
}

const isNode = (value: unknown): value is AdfNode => typeof value === 'object' && value !== null;
const children = (node: AdfNode): AdfNode[] =>
  Array.isArray(node.content) ? node.content.filter(isNode) : [];
const attr = (node: AdfNode, name: string): unknown =>
  isNode(node.attrs) ? (node.attrs as Record<string, unknown>)[name] : undefined;

/** Evita que el texto abra formato, enlaces o cierre una celda de tabla. */
const escapeText = (text: string) => text.replace(/([\\`*_[\]|])/g, '\\$1');
const safeUrl = (href: unknown): string | null =>
  typeof href === 'string' && /^(https?:|mailto:)/i.test(href)
    ? href.replace(/[()\s<>]/g, (char) => encodeURIComponent(char))
    : null;

function inline(node: AdfNode, depth: number): string {
  if (depth > MAX_DEPTH) return UNSUPPORTED;
  switch (node.type) {
    case 'text': {
      let text = typeof node.text === 'string' ? node.text : '';
      const marks = Array.isArray(node.marks) ? node.marks.filter(isNode) : [];
      text = marks.some((mark) => mark.type === 'code')
        ? `\`${text.replace(/`/g, "'")}\``
        : escapeText(text);
      for (const mark of marks) {
        if (mark.type === 'strong') text = `**${text}**`;
        else if (mark.type === 'em') text = `_${text}_`;
        else if (mark.type === 'strike') text = `~~${text}~~`;
        else if (mark.type === 'link') {
          const href = safeUrl(attr(mark, 'href'));
          if (href) text = `[${text}](${href})`;
        }
      }
      return text;
    }
    case 'hardBreak':
      return '  \n';
    case 'mention':
      return escapeText(String(attr(node, 'text') ?? '@usuario'));
    case 'emoji':
      return String(attr(node, 'text') ?? attr(node, 'shortName') ?? '');
    case 'inlineCard': {
      const url = safeUrl(attr(node, 'url'));
      return url ? `<${url}>` : UNSUPPORTED;
    }
    default:
      return UNSUPPORTED;
  }
}

const inlineChildren = (node: AdfNode, depth: number) =>
  children(node)
    .map((child) => inline(child, depth + 1))
    .join('');

function list(node: AdfNode, depth: number, marker: (i: number, item: AdfNode) => string): string {
  return children(node)
    .map((item, i) => {
      const lead = marker(i, item);
      const text = children(item)
        .map((child) => block(child, depth + 2))
        .join('\n');
      return text
        .split('\n')
        .map((line, n) => (n === 0 ? lead + line : ' '.repeat(lead.length) + line))
        .join('\n');
    })
    .join('\n');
}

function table(node: AdfNode, depth: number): string {
  const rows = children(node).map((row) =>
    children(row).map((cell) =>
      children(cell)
        .map((child) => block(child, depth + 2).trim())
        .join(' ')
        .replace(/\s*\n+\s*/g, ' ')
        // El texto ya escapa sus `|`; quedan los de un código en línea.
        .replace(/(?<!\\)\|/g, '\\|'),
    ),
  );
  const [head, ...body] = rows;
  if (!head) return '';
  const width = Math.max(...rows.map((row) => row.length), 1);
  const line = (row: string[]) =>
    `| ${Array.from({ length: width }, (_, i) => row[i] ?? '').join(' | ')} |`;
  return [line(head), line(Array<string>(width).fill('---')), ...body.map(line)].join('\n');
}

function blocks(node: AdfNode, depth: number): string {
  return children(node)
    .map((child) => block(child, depth + 1))
    .join('\n\n');
}

function block(node: AdfNode, depth: number): string {
  if (depth > MAX_DEPTH) return UNSUPPORTED;
  switch (node.type) {
    case 'paragraph':
      return inlineChildren(node, depth);
    case 'heading': {
      const level = Math.min(Math.max(Number(attr(node, 'level')) || 1, 1), 6);
      return `${'#'.repeat(level)} ${inlineChildren(node, depth)}`;
    }
    case 'bulletList':
      return list(node, depth, () => '- ');
    case 'orderedList': {
      const start = Number(attr(node, 'order')) || 1;
      return list(node, depth, (i) => `${start + i}. `);
    }
    case 'taskList':
      return list(node, depth, (_, item) => (attr(item, 'state') === 'DONE' ? '- [x] ' : '- [ ] '));
    case 'listItem':
    case 'taskItem':
      return blocks(node, depth);
    case 'codeBlock': {
      const language = String(attr(node, 'language') ?? '').replace(/[^A-Za-z0-9_+-]/g, '');
      const code = children(node)
        .map((child) => (typeof child.text === 'string' ? child.text : ''))
        .join('');
      const longest = Math.max(0, ...[...code.matchAll(/`+/g)].map((match) => match[0].length));
      const fence = '`'.repeat(Math.max(3, longest + 1));
      return `${fence}${language}\n${code}\n${fence}`;
    }
    case 'blockquote':
    case 'panel':
      return blocks(node, depth)
        .split('\n')
        .map((line) => `> ${line}`)
        .join('\n');
    case 'rule':
      return '---';
    case 'table':
      return table(node, depth);
    case 'text':
    case 'hardBreak':
    case 'mention':
    case 'emoji':
    case 'inlineCard':
      return inline(node, depth);
    default:
      return UNSUPPORTED;
  }
}

/** Lo que el conversor de escritura (`markdown.ts`) sabe volver a armar. */
const WRITABLE_NODES = new Set([
  'doc',
  'paragraph',
  'heading',
  'bulletList',
  'orderedList',
  'listItem',
  'codeBlock',
  'blockquote',
  'table',
  'tableRow',
  'tableCell',
  'tableHeader',
  'rule',
  'hardBreak',
  'text',
]);
const WRITABLE_MARKS = new Set(['strong', 'em', 'code', 'strike', 'link']);

/**
 * Si reescribir desde Markdown perdería algo del documento (casillas, menciones, paneles, colores,
 * celdas unidas, medios…), aunque al leerlo se vea como texto corriente.
 */
export function losesFormat(node: unknown, depth = 0): boolean {
  if (!isNode(node)) return false;
  if (depth > MAX_DEPTH || !WRITABLE_NODES.has(String(node.type))) return true;
  if (Number(attr(node, 'colspan') ?? 1) > 1 || Number(attr(node, 'rowspan') ?? 1) > 1) return true;
  const marks = Array.isArray(node.marks) ? node.marks.filter(isNode) : [];
  if (marks.some((mark) => !WRITABLE_MARKS.has(String(mark.type)))) return true;
  return children(node).some((child) => losesFormat(child, depth + 1));
}

/** Convierte un documento ADF a Markdown; lo que no sea un documento ADF o esté vacío da `null`. */
export function adfToMarkdown(doc: unknown): string | null {
  if (!isNode(doc) || doc.type !== 'doc') return null;
  const text = blocks(doc, 0).trim();
  return text === '' ? null : text;
}
