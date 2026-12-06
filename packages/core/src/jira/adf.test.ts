import { describe, expect, it } from 'vitest';
import { adfToMarkdown, UNSUPPORTED } from './adf.js';

const doc = (...content: unknown[]) => ({ type: 'doc', version: 1, content });
const text = (value: string, marks?: unknown[]) => ({ type: 'text', text: value, marks });
const p = (...content: unknown[]) => ({ type: 'paragraph', content });

describe('adfToMarkdown', () => {
  it('no convierte lo que no es un documento ADF ni uno vacío', () => {
    expect(adfToMarkdown(null)).toBeNull();
    expect(adfToMarkdown('texto')).toBeNull();
    expect(adfToMarkdown({ type: 'paragraph' })).toBeNull();
    expect(adfToMarkdown(doc())).toBeNull();
  });

  it('convierte párrafos separados por una línea en blanco', () => {
    expect(adfToMarkdown(doc(p(text('Uno')), p(text('Dos'))))).toBe('Uno\n\nDos');
  });

  it('convierte títulos de nivel 1 a 6 y acota el nivel', () => {
    const heading = (level: number) => ({
      type: 'heading',
      attrs: { level },
      content: [text('Título')],
    });
    expect(adfToMarkdown(doc(heading(1), heading(3), heading(9)))).toBe(
      '# Título\n\n### Título\n\n###### Título',
    );
  });

  it('convierte negrita, cursiva, tachado y código en línea', () => {
    const marked = p(
      text('a', [{ type: 'strong' }]),
      text('b', [{ type: 'em' }]),
      text('c', [{ type: 'strike' }]),
      text('d`e', [{ type: 'code' }]),
    );
    expect(adfToMarkdown(doc(marked))).toBe("**a**_b_~~c~~`d'e`");
  });

  it('escapa los caracteres de Markdown del texto', () => {
    expect(adfToMarkdown(doc(p(text('a*b_c [x] | `y`'))))).toBe('a\\*b\\_c \\[x\\] \\| \\`y\\`');
  });

  it('convierte enlaces http y mailto, y descarta los de otro esquema', () => {
    const link = (href: string) => text('aquí', [{ type: 'link', attrs: { href } }]);
    expect(adfToMarkdown(doc(p(link('https://ejemplo.test/a b'))))).toBe(
      '[aquí](https://ejemplo.test/a%20b)',
    );
    expect(adfToMarkdown(doc(p(link('mailto:a@ejemplo.test'))))).toBe(
      '[aquí](mailto:a@ejemplo.test)',
    );
    expect(adfToMarkdown(doc(p(link('javascript:alert(1)'))))).toBe('aquí');
  });

  it('convierte listas con y sin orden, anidadas', () => {
    const item = (...content: unknown[]) => ({ type: 'listItem', content });
    const bullets = {
      type: 'bulletList',
      content: [
        item(p(text('uno')), {
          type: 'orderedList',
          attrs: { order: 3 },
          content: [item(p(text('tres'))), item(p(text('cuatro')))],
        }),
        item(p(text('dos'))),
      ],
    };
    expect(adfToMarkdown(doc(bullets))).toBe('- uno\n  3. tres\n  4. cuatro\n- dos');
  });

  it('convierte listas de verificación', () => {
    const task = (state: string, value: string) => ({
      type: 'taskItem',
      attrs: { state },
      content: [text(value)],
    });
    const list = { type: 'taskList', content: [task('DONE', 'hecho'), task('TODO', 'falta')] };
    expect(adfToMarkdown(doc(list))).toBe('- [x] hecho\n- [ ] falta');
  });

  it('convierte bloques de código con lenguaje y alarga la valla si hace falta', () => {
    const code = (language: string, value: string) => ({
      type: 'codeBlock',
      attrs: { language },
      content: [text(value)],
    });
    expect(adfToMarkdown(doc(code('ts', 'const a = 1;')))).toBe('```ts\nconst a = 1;\n```');
    expect(adfToMarkdown(doc(code('x"y', 'a ``` b')))).toBe('````xy\na ``` b\n````');
  });

  it('convierte citas, paneles y reglas', () => {
    expect(adfToMarkdown(doc({ type: 'blockquote', content: [p(text('cita'))] }))).toBe('> cita');
    expect(adfToMarkdown(doc({ type: 'panel', content: [p(text('aviso'))] }))).toBe('> aviso');
    expect(adfToMarkdown(doc(p(text('a')), { type: 'rule' }))).toBe('a\n\n---');
  });

  it('convierte tablas con encabezado y completa las filas cortas', () => {
    const cell = (type: string, value: string) => ({ type, content: [p(text(value))] });
    const table = {
      type: 'table',
      content: [
        { type: 'tableRow', content: [cell('tableHeader', 'A'), cell('tableHeader', 'B')] },
        { type: 'tableRow', content: [cell('tableCell', 'x|y')] },
      ],
    };
    expect(adfToMarkdown(doc(table))).toBe('| A | B |\n| --- | --- |\n| x\\|y |  |');
  });

  it('convierte saltos de línea, menciones, emojis y tarjetas', () => {
    const content = p(
      text('a'),
      { type: 'hardBreak' },
      { type: 'mention', attrs: { text: '@Ana' } },
      { type: 'emoji', attrs: { shortName: ':ok:', text: '👍' } },
      { type: 'inlineCard', attrs: { url: 'https://ejemplo.test/x' } },
      { type: 'inlineCard', attrs: { url: 'javascript:x' } },
    );
    expect(adfToMarkdown(doc(content))).toBe(`a  \n@Ana👍<https://ejemplo.test/x>${UNSUPPORTED}`);
  });

  it('marca como no soportado un nodo desconocido, también dentro de otro', () => {
    expect(adfToMarkdown(doc({ type: 'extension', attrs: {} }))).toBe(UNSUPPORTED);
    expect(adfToMarkdown(doc(p(text('a'), { type: 'raro' })))).toBe(`a${UNSUPPORTED}`);
    expect(adfToMarkdown(doc({ type: 'mediaSingle', content: [] }))).toBe(UNSUPPORTED);
  });

  it('tolera nodos mal formados y corta una anidación excesiva', () => {
    expect(adfToMarkdown(doc(null, 7, { content: 'x' }))).toBe(UNSUPPORTED);
    let deep: unknown = p(text('fondo'));
    for (let i = 0; i < 60; i += 1) deep = { type: 'blockquote', content: [deep] };
    expect(adfToMarkdown(doc(deep))).toContain(UNSUPPORTED);
  });

  it('usa valores por defecto cuando faltan atributos', () => {
    const empty = (type: string, extra: object = {}) => ({ type, ...extra });
    expect(adfToMarkdown(doc(empty('heading', { content: [text('T')] })))).toBe('# T');
    expect(
      adfToMarkdown(
        doc(empty('orderedList', { content: [empty('listItem', { content: [p(text('a'))] })] })),
      ),
    ).toBe('1. a');
    expect(adfToMarkdown(doc(empty('bulletList')))).toBeNull();
    expect(adfToMarkdown(doc(p(empty('mention'))))).toBe('@usuario');
    expect(adfToMarkdown(doc(p({ type: 'emoji', attrs: { shortName: ':ok:' } })))).toBe(':ok:');
    expect(adfToMarkdown(doc(p(empty('emoji'))))).toBeNull();
    expect(adfToMarkdown(doc(p(empty('inlineCard'))))).toBe(UNSUPPORTED);
    expect(adfToMarkdown(doc(p(empty('text'))))).toBeNull();
    expect(adfToMarkdown(doc(empty('table')))).toBeNull();
    expect(
      adfToMarkdown(doc(empty('codeBlock', { content: [empty('hardBreak'), text('x')] }))),
    ).toBe('```\nx\n```');
    expect(adfToMarkdown(doc(p(text('a', [{ type: 'link' }, { type: 'otra' }]))))).toBe('a');
    expect(adfToMarkdown(doc(p(text('a', [{ type: 'link', attrs: { href: 5 } }]))))).toBe('a');
    expect(adfToMarkdown(doc(p({ type: 'text', text: 7 })))).toBeNull();
  });

  it('no deja pasar HTML: el texto queda como texto', () => {
    expect(adfToMarkdown(doc(p(text('<script>x</script>'))))).toBe('<script>x</script>');
  });
});
