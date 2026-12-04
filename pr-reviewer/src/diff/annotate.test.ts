import { describe, expect, it } from 'vitest';
import { annotatePatch } from './annotate.js';

const patch = (...lines: string[]) => lines.join('\n');

/** Los números que aparecen marcados en el texto anotado. */
const marked = (text: string) =>
  text.split('\n').flatMap((line) => {
    const found = /^L(\d+) /.exec(line);
    return found ? [Number(found[1])] : [];
  });

const CASES = {
  simple: patch('@@ -1,3 +1,4 @@', ' uno', '+dos', ' tres', ' cuatro'),
  varios: patch(
    '@@ -1,2 +1,3 @@ function a() {',
    ' uno',
    '+dos',
    ' tres',
    '@@ -40,3 +41,3 @@',
    ' cuarenta',
    '-viejo',
    '+nuevo',
    ' fin',
  ),
  eliminadas: patch('@@ -5,4 +5,2 @@', ' antes', '-fuera', '--- también fuera', ' después'),
  sinSaltoFinal: patch(
    '@@ -1 +1 @@',
    '-viejo',
    '\\ No newline at end of file',
    '+nuevo',
    '\\ No newline at end of file',
  ),
  nuevo: patch('@@ -0,0 +1,3 @@', '+uno', '+', '+tres'),
};

describe('annotatePatch', () => {
  it('numera un hunk simple', () => {
    const { text, validNewLines } = annotatePatch(CASES.simple);
    expect(text).toBe(patch('@@ -1,3 +1,4 @@', 'L1   uno', 'L2 + dos', 'L3   tres', 'L4   cuatro'));
    expect([...validNewLines]).toEqual([1, 2, 3, 4]);
  });

  it('retoma la numeración en cada hunk', () => {
    const { text, validNewLines } = annotatePatch(CASES.varios);
    expect(text).toBe(
      patch(
        '@@ -1,2 +1,3 @@ function a() {',
        'L1   uno',
        'L2 + dos',
        'L3   tres',
        '@@ -40,3 +41,3 @@',
        'L41   cuarenta',
        '     - viejo',
        'L42 + nuevo',
        'L43   fin',
      ),
    );
    expect([...validNewLines]).toEqual([1, 2, 3, 41, 42, 43]);
  });

  it('no numera las líneas eliminadas', () => {
    const { text, validNewLines } = annotatePatch(CASES.eliminadas);
    expect(text).toBe(
      patch(
        '@@ -5,4 +5,2 @@',
        'L5   antes',
        '     - fuera',
        '     - -- también fuera',
        'L6   después',
      ),
    );
    expect([...validNewLines]).toEqual([5, 6]);
  });

  it('conserva `\\ No newline at end of file` sin contarla', () => {
    const { text, validNewLines } = annotatePatch(CASES.sinSaltoFinal);
    expect(text).toBe(
      patch(
        '@@ -1 +1 @@',
        '     - viejo',
        '\\ No newline at end of file',
        'L1 + nuevo',
        '\\ No newline at end of file',
      ),
    );
    expect([...validNewLines]).toEqual([1]);
  });

  it('numera un archivo nuevo desde 1, también las líneas vacías', () => {
    const { text, validNewLines } = annotatePatch(CASES.nuevo);
    expect(text).toBe(patch('@@ -0,0 +1,3 @@', 'L1 + uno', 'L2 + ', 'L3 + tres'));
    expect([...validNewLines]).toEqual([1, 2, 3]);
  });

  it('ignora el salto de línea final del diff', () => {
    expect([...annotatePatch(`${CASES.nuevo}\n`).validNewLines]).toEqual([1, 2, 3]);
  });

  it('no numera un diff vacío', () => {
    expect(annotatePatch('')).toEqual({ text: '', validNewLines: new Set() });
  });

  it.each(Object.entries(CASES))(
    '`validNewLines` coincide con las líneas marcadas (%s)',
    (_, p) => {
      const { text, validNewLines } = annotatePatch(p);
      expect(marked(text)).toEqual([...validNewLines]);
    },
  );
});
