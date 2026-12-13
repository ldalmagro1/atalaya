/**
 * Claves de issues (`ABC-12`) dentro de un texto, convertidas en botones. Solo cuentan las claves
 * conocidas: cualquier otra queda como texto.
 */
export interface KeyLinks {
  keys: ReadonlySet<string>;
  onKey: (key: string) => void;
}

/** El texto partido en tramos; `key` marca los que son una clave conocida. */
export function splitKeys(text: string, keys: ReadonlySet<string>) {
  const parts: { text: string; key?: string }[] = [];
  let from = 0;
  // Sin pegarse a otra letra, número o guion: ni `XABC-1` ni `ABC-1-rama` son la clave `ABC-1`.
  for (const match of text.matchAll(/(?<![\w-])[A-Z][A-Z0-9_]*-[1-9]\d*(?![\w-])/g)) {
    const [key] = match;
    if (!keys.has(key)) continue;
    if (match.index > from) parts.push({ text: text.slice(from, match.index) });
    parts.push({ text: key, key });
    from = match.index + key.length;
  }
  if (from < text.length) parts.push({ text: text.slice(from) });
  return parts;
}

export function KeyButton({ issueKey, onKey }: { issueKey: string; onKey: (key: string) => void }) {
  return (
    <button
      type="button"
      className="inline text-accent-600 underline hover:text-accent-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500"
      onClick={() => onKey(issueKey)}
    >
      {issueKey}
    </button>
  );
}

/** Un texto plano con sus claves conocidas como botones. */
export function KeyText({ text, links }: { text: string; links: KeyLinks }) {
  return (
    <>
      {splitKeys(text, links.keys).map((part, index) =>
        part.key ? <KeyButton key={index} issueKey={part.key} onKey={links.onKey} /> : part.text,
      )}
    </>
  );
}

interface MdastNode {
  type: string;
  value?: string;
  url?: string;
  children?: MdastNode[];
  data?: { hProperties?: Record<string, string> };
}

/**
 * Complemento de remark: en el texto de un Markdown, cada clave conocida pasa a ser un enlace
 * marcado con `data-issue-key`, que `MarkdownView` dibuja como botón. El código no cambia (no es un
 * nodo de texto) y lo que ya está dentro de un enlace tampoco.
 */
export function remarkIssueKeys(keys: ReadonlySet<string>) {
  const visit = (node: MdastNode) => {
    if (node.type === 'link' || node.type === 'linkReference') return;
    if (!node.children) return;
    node.children = node.children.flatMap((child) => {
      if (child.type !== 'text' || !child.value) {
        visit(child);
        return [child];
      }
      return splitKeys(child.value, keys).map((part): MdastNode =>
        part.key
          ? {
              type: 'link',
              url: '',
              data: { hProperties: { 'data-issue-key': part.key } },
              children: [{ type: 'text', value: part.text }],
            }
          : { type: 'text', value: part.text },
      );
    });
  };
  return () => visit;
}
