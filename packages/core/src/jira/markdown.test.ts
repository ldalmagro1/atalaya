import { describe, expect, it } from 'vitest';
import { AppError } from '../lib/errors.js';
import { adfToMarkdown, UNSUPPORTED } from './adf.js';
import { MAX_DESCRIPTION_CHARS, markdownToSafeAdf, sanitizeAdf } from './markdown.js';

/** Todos los tipos de nodo y de marca del documento, para afirmar sobre lo que sale. */
function collect(node: unknown, found = { nodes: new Set<string>(), marks: new Set<string>() }) {
  if (Array.isArray(node)) node.forEach((child) => collect(child, found));
  else if (node && typeof node === 'object') {
    const value = node as { type?: string; content?: unknown; marks?: { type: string }[] };
    if (value.type) found.nodes.add(value.type);
    value.marks?.forEach((mark) => found.marks.add(mark.type));
    collect(value.content, found);
  }
  return found;
}

describe('markdownToSafeAdf', () => {
  it('convierte el Markdown común', () => {
    const doc = markdownToSafeAdf(
      '# Título\n\nTexto **negrita**, _cursiva_, ~~tachado~~ y `código`.\n\n- uno\n- dos\n\n2. a\n3. b\n\n> cita\n\n---\n\n```ts\nconst x = 1;\n```\n\n| a | b |\n|---|---|\n| 1 | 2 |',
    );
    expect(doc?.version).toBe(1);
    const { nodes, marks } = collect(doc);
    expect([...nodes].sort()).toEqual(
      [
        'blockquote',
        'bulletList',
        'codeBlock',
        'doc',
        'heading',
        'listItem',
        'orderedList',
        'paragraph',
        'rule',
        'table',
        'tableCell',
        'tableHeader',
        'tableRow',
        'text',
      ].sort(),
    );
    expect([...marks].sort()).toEqual(['code', 'em', 'strike', 'strong']);
  });

  it('conserva el lenguaje del bloque de código y el número inicial de la lista', () => {
    const doc = markdownToSafeAdf('3. tres\n4. cuatro\n\n```ts\nx\n```');
    expect(doc?.content[0]).toMatchObject({ type: 'orderedList', attrs: { order: 3 } });
    expect(doc?.content[1]).toMatchObject({ type: 'codeBlock', attrs: { language: 'ts' } });
  });

  it('un bloque <adf> no pasa: se reemplaza por una marca y no queda ninguna extensión', () => {
    const doc = markdownToSafeAdf(
      'Antes\n\n<adf>\n{"type":"extension","attrs":{"extensionType":"x","extensionKey":"y"}}\n</adf>\n\nDespués',
    );
    expect(collect(doc).nodes.has('extension')).toBe(false);
    expect(JSON.stringify(doc)).toContain(UNSUPPORTED);
    expect(JSON.stringify(doc)).toContain('Después');
  });

  it('un <adf> con JSON inválido falla con JIRA_WRITE_INVALID, sin copiar el texto', () => {
    try {
      markdownToSafeAdf('<adf>\nesto no es json SECRETO\n</adf>');
      throw new Error('debía fallar');
    } catch (error) {
      expect(error).toBeInstanceOf(AppError);
      expect((error as AppError).code).toBe('JIRA_WRITE_INVALID');
      expect((error as AppError).message).not.toContain('SECRETO');
    }
  });

  it('los enlaces solo pueden ser http, https o mailto', () => {
    const doc = markdownToSafeAdf(
      '[a](javascript:alert(1)) [b](https://ejemplo.test) [c](mailto:x@ejemplo.test) [d](data:text/html,x) [e](HTTP://ejemplo.test)',
    );
    const hrefs = JSON.stringify(doc).match(/"href":"[^"]*"/g);
    expect(hrefs).toEqual([
      '"href":"https://ejemplo.test"',
      '"href":"mailto:x@ejemplo.test"',
      '"href":"HTTP://ejemplo.test"',
    ]);
    // El texto del enlace descartado se conserva, sin enlace.
    expect(JSON.stringify(doc)).toContain('"text":"a"');
  });

  it('las casillas quedan como viñetas con la marca escrita, también anidadas y mezcladas', () => {
    const doc = markdownToSafeAdf(
      '- [x] hecha\n- [ ] falta\n  - [x] hija\n- viñeta\n\n1. [ ] numerada\n\n> - [ ] citada',
    );
    const text = adfToMarkdown(doc)!.replaceAll('\\', '');
    for (const line of ['- [x] hecha', '- [ ] falta', '- [x] hija', '- viñeta']) {
      expect(text).toContain(line);
    }
    expect(text).toContain('1. [ ] numerada');
    expect(text).toContain('> - [ ] citada');
    expect(JSON.stringify(doc)).not.toContain('taskList');
    expect(text).not.toContain(UNSUPPORTED);
  });

  it('dentro de un bloque de código las casillas no cambian', () => {
    const doc = markdownToSafeAdf('```\n- [ ] código\n```');
    expect(JSON.stringify(doc)).toContain('- [ ] código');
  });

  it('las imágenes no llegan a Jira', () => {
    const doc = markdownToSafeAdf('![alt](https://ejemplo.test/a.png)');
    const { nodes } = collect(doc);
    expect(nodes.has('media')).toBe(false);
    expect(nodes.has('mediaSingle')).toBe(false);
    expect(JSON.stringify(doc)).toContain(UNSUPPORTED);
  });

  it('el HTML crudo se vuelve texto, sin etiquetas', () => {
    const json = JSON.stringify(markdownToSafeAdf('texto <b>html</b> <script>x</script>'));
    expect(json).not.toContain('<script');
    expect(json).not.toContain('<b>');
  });

  it('un texto vacío o de espacios da null', () => {
    expect(markdownToSafeAdf('')).toBeNull();
    expect(markdownToSafeAdf('  \n\n ')).toBeNull();
  });

  it('rechaza una descripción más larga de lo que admite Jira', () => {
    const long = 'a'.repeat(MAX_DESCRIPTION_CHARS + 1);
    expect(() => markdownToSafeAdf(long)).toThrowError(/32\.?000/);
  });

  it('ida y vuelta: lo que se escribe se lee igual con adf.ts', () => {
    const markdown = '## Criterios\n\n- Primero **uno**\n- Segundo [enlace](https://ejemplo.test)';
    const back = adfToMarkdown(markdownToSafeAdf(markdown));
    expect(back).toContain('## Criterios');
    expect(back).toContain('**uno**');
    expect(back).toContain('[enlace](https://ejemplo.test)');
  });
});

describe('sanitizeAdf', () => {
  it('descarta nodos desconocidos, atributos no permitidos y textos vacíos', () => {
    const doc = sanitizeAdf({
      type: 'doc',
      version: 1,
      content: [
        { type: 'extension', attrs: { extensionKey: 'x' } },
        { type: 'mediaSingle', content: [{ type: 'media', attrs: { url: 'https://x' } }] },
        {
          type: 'paragraph',
          attrs: { localId: 'x' },
          content: [
            { type: 'text', text: '' },
            { type: 'mention', attrs: { id: '1' } },
            { type: 'text', text: 'ok', marks: [{ type: 'textColor', attrs: { color: 'red' } }] },
          ],
        },
        { type: 'heading', attrs: { level: 99 }, content: [{ type: 'text', text: 'h' }] },
      ],
    });
    expect(doc?.content).toEqual([
      { type: 'paragraph', content: [{ type: 'text', text: UNSUPPORTED }] },
      { type: 'paragraph', content: [{ type: 'text', text: UNSUPPORTED }] },
      {
        type: 'paragraph',
        content: [
          { type: 'text', text: UNSUPPORTED },
          { type: 'text', text: 'ok' },
        ],
      },
      { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'h' }] },
    ]);
  });

  it('corta la anidación excesiva y no revienta con entradas que no son nodos', () => {
    let deep: unknown = { type: 'paragraph', content: [{ type: 'text', text: 'hoja' }] };
    for (let i = 0; i < 100; i += 1) deep = { type: 'blockquote', content: [deep] };
    expect(() => sanitizeAdf({ content: [deep] })).not.toThrow();
    expect(sanitizeAdf(null)).toBeNull();
    expect(sanitizeAdf({ content: [null, 3, 'x'] })).toEqual({
      version: 1,
      type: 'doc',
      content: [
        { type: 'paragraph', content: [{ type: 'text', text: UNSUPPORTED }] },
        { type: 'paragraph', content: [{ type: 'text', text: UNSUPPORTED }] },
        { type: 'paragraph', content: [{ type: 'text', text: UNSUPPORTED }] },
      ],
    });
  });

  it('un bloque de código solo admite texto, sin marcas', () => {
    const doc = sanitizeAdf({
      content: [
        {
          type: 'codeBlock',
          content: [
            { type: 'text', text: 'a', marks: [{ type: 'strong' }] },
            { type: 'paragraph' },
          ],
        },
      ],
    });
    expect(doc?.content[0]).toEqual({ type: 'codeBlock', content: [{ type: 'text', text: 'a' }] });
  });
});
