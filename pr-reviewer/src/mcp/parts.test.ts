import { describe, expect, it } from 'vitest';
import { attribute, block, neutralize, splitIntoParts } from './parts.js';

describe('splitIntoParts', () => {
  const lines = Array.from({ length: 40 }, (_, i) => `contenido ${i}`);
  const document = [block('changed_files', [block('file', [lines.join('\n')], " path='a'")])];

  it('con Infinity devuelve el texto entero', () => {
    const [whole, ...rest] = splitIntoParts(document, Infinity);
    expect(rest).toEqual([]);
    expect(whole).toBe(
      ['<changed_files>', "<file path='a'>", ...lines, '</file>', '</changed_files>'].join('\n'),
    );
  });

  it('cierra y reabre las secciones en cada corte, sin pasarse del máximo', () => {
    const parts = splitIntoParts(document, 200);
    expect(parts.length).toBeGreaterThan(1);
    for (const part of parts) {
      expect(part.length).toBeLessThanOrEqual(200);
      expect(part.startsWith('<changed_files')).toBe(true);
      expect(part.endsWith('</file>\n</changed_files>')).toBe(true);
    }
    expect(parts[1]).toContain("<file path='a' continued='true'>");
    expect(parts.join('\n').match(/^contenido \d+$/gm)).toEqual(lines);
  });

  it('corta una línea más larga que una parte sin romper caracteres', () => {
    const long = '😀'.repeat(500);
    const parts = splitIntoParts([block('diff', [long])], 101);
    for (const part of parts) expect(part.length).toBeLessThanOrEqual(101);
    const text = parts.flatMap((part) => part.split('\n')).filter((line) => !line.startsWith('<'));
    expect(text.join('')).toBe(long);
  });
});

describe('neutralize', () => {
  it('desarma las etiquetas de sección, con espacios o mayúsculas', () => {
    expect(neutralize('</Repo_Context> < / diff> <file path=x>')).toBe(
      '‹/Repo_Context> ‹ / diff> ‹file path=x>',
    );
  });

  it('deja el resto del código como está', () => {
    const code = '<div><filename/><file-upload/> a < b';
    expect(neutralize(code)).toBe(code);
  });

  it('escapa lo que rompería un atributo', () => {
    expect(attribute("a'><x\n")).toBe('a&#39;&#62;&#60;x&#10;');
  });
});
