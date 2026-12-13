import { describe, expect, it } from 'vitest';
import { createIdMatcher } from './pattern.js';
import { extractFromTestFile } from './tests.js';

const matcher = createIdMatcher('^DEMO-\\d+$', 'DEMO');
const refs = (path: string, content: string) =>
  extractFromTestFile(matcher, path, content).refs.map(
    (ref) => `${ref.issueKey} en ${ref.location}`,
  );

describe('pruebas en JavaScript y TypeScript', () => {
  it('lee nombres de suites y casos, comentarios y etiquetas, no los datos', () => {
    const content = [
      '// Cubre DEMO-1',
      "describe('DEMO-2 inicio', () => {",
      '  it.only("demo-3 rechaza", () => {',
      "    const datos = { clave: 'DEMO-99' };",
      '  });',
      '  /* Regresión de DEMO-4',
      '     y de DEMO-5 */ const x = "DEMO-98";',
      "  test.skip(`DEMO-6`, () => {}, { tags: ['DEMO-7'] });",
      "  it('a', () => {}); /* DEMO-8 */",
      '});',
    ].join('\n');
    expect(refs('src/a.test.ts', content)).toEqual([
      'DEMO-1 en src/a.test.ts:1',
      'DEMO-2 en src/a.test.ts:2',
      'DEMO-3 en src/a.test.ts:3',
      'DEMO-4 en src/a.test.ts:6',
      'DEMO-5 en src/a.test.ts:7',
      'DEMO-6 en src/a.test.ts:8',
      'DEMO-7 en src/a.test.ts:8',
      'DEMO-8 en src/a.test.ts:9',
    ]);
  });

  it('cuenta una vez la key de una línea que es comentario y etiqueta', () => {
    expect(refs('a.spec.js', '// @issue DEMO-1')).toEqual(['DEMO-1 en a.spec.js:1']);
  });

  it('no acepta el guion bajo fuera de Python, pero lo marca como parecido', () => {
    const found = extractFromTestFile(matcher, 'a.test.ts', '// caso de demo_15');
    expect(found.refs).toEqual([]);
    expect(found.similar).toEqual([
      { foundKey: 'demo_15', suggestedKey: 'DEMO-15', location: 'a.test.ts:1' },
    ]);
  });
});

describe('pruebas en Python', () => {
  it('lee docstrings, nombres de pruebas con guion bajo, comentarios y decoradores', () => {
    const content = [
      '"""Pruebas de DEMO-20."""',
      'import pytest',
      '',
      '@pytest.mark.issue("DEMO-21")',
      'def test_demo_22_paga():  # ver DEMO-23',
      '    assert cobrar("DEMO-98")',
      '',
      'class TestDemo24:',
      "    '''",
      '    Historia DEMO-25',
      "    '''",
      '    async def test_otra(self):',
      '        pass',
    ].join('\n');
    expect(refs('tests/test_pagos.py', content)).toEqual([
      'DEMO-20 en tests/test_pagos.py:1',
      'DEMO-21 en tests/test_pagos.py:4',
      'DEMO-22 en tests/test_pagos.py:5',
      'DEMO-23 en tests/test_pagos.py:5',
      'DEMO-25 en tests/test_pagos.py:10',
    ]);
  });

  it('no toma como parecida una key pegada al nombre de la clase', () => {
    const found = extractFromTestFile(matcher, 't.py', 'class TestDemo24:');
    expect(found.similar).toEqual([]);
  });
});
