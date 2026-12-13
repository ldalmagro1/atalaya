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

  it('lee el nombre de la segunda llamada de .each, también en tabla', () => {
    const content = [
      "it.each([[1], [2]])('DEMO-1 caso %s', (n) => {});",
      'describe.each`',
      '  a | b',
      "  ${'DEMO-98'} | ${2}",
      "`('DEMO-2 con $a', () => {});",
      'test.concurrent.each([\'DEMO-97\'])("DEMO-3 %s", () => {});',
    ].join('\n');
    expect(refs('a.test.ts', content)).toEqual([
      'DEMO-1 en a.test.ts:1',
      'DEMO-2 en a.test.ts:5',
      'DEMO-3 en a.test.ts:6',
    ]);
  });

  it('lee declaraciones en varias líneas y numera la línea del nombre', () => {
    const content = ['describe(', '  // DEMO-1', "  'DEMO-2 inicio',", '  () => {},', ');'];
    expect(refs('a.test.ts', content.join('\n'))).toEqual([
      'DEMO-1 en a.test.ts:2',
      'DEMO-2 en a.test.ts:3',
    ]);
  });

  it('no toma .test( de un método ni de una regex como nombre de prueba', () => {
    const content = [
      "expect(/x/.test('DEMO-99')).toBe(false);",
      "expect(patron . test('DEMO-98')).toBe(true);",
      "const contest = test('DEMO-1 sí es una prueba', () => {});",
    ].join('\n');
    expect(refs('a.test.ts', content)).toEqual(['DEMO-1 en a.test.ts:3']);
  });

  it('no toma por comentario un // o un /* dentro de un string', () => {
    const content = [
      "it('DEMO-1 abre https://example.com/x', () => {",
      "  const glob = '**/*.test.ts';",
      '  const url = `http://example.com/${"DEMO-99"}`;',
      "  expect(match('DEMO-98')).toBe(true);",
      '});',
      '// DEMO-2 sigue siendo comentario',
      "const div = 4 / 2; const re = /'/; it('DEMO-3', () => {});",
    ].join('\n');
    expect(refs('a.test.ts', content)).toEqual([
      'DEMO-1 en a.test.ts:1',
      'DEMO-2 en a.test.ts:6',
      'DEMO-3 en a.test.ts:7',
    ]);
  });

  it('lee etiquetas de Playwright y decoradores de etiqueta, no otros', () => {
    const content = [
      "test('caso', { tag: '@DEMO-1' }, () => {});",
      "test('otro', { tag: ['@DEMO-2', '@DEMO-3'] }, () => {});",
      "@Tag('DEMO-4') @Inject('DEMO-99') class Caso {}",
    ].join('\n');
    expect(refs('a.spec.ts', content)).toEqual([
      'DEMO-1 en a.spec.ts:1',
      'DEMO-2 en a.spec.ts:2',
      'DEMO-3 en a.spec.ts:2',
      'DEMO-4 en a.spec.ts:3',
    ]);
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

  it('no toma los datos de parametrize ni los strings triples que no abren sentencia', () => {
    const content = [
      '@pytest.mark.parametrize("clave", ["DEMO-99", "DEMO-98"])',
      '@pytest.mark.issue(',
      '    "DEMO-1",',
      ')',
      'def test_pago(clave):',
      '    cuerpo = """',
      '    DEMO-97',
      '    """',
      '    consulta(',
      "        '''DEMO-96'''",
      '    )',
      '    """DEMO-2 explica el caso"""',
    ].join('\n');
    expect(refs('t.py', content)).toEqual(['DEMO-1 en t.py:3', 'DEMO-2 en t.py:12']);
  });

  it('no toma por comentario un # dentro de un string', () => {
    const content = [
      'def test_url():',
      '    url = "https://example.com/#DEMO-99"',
      "    ruta = r'a#DEMO-98'  # DEMO-1",
      '    x = f"{1}" "#DEMO-97"',
    ].join('\n');
    expect(refs('t.py', content)).toEqual(['DEMO-1 en t.py:3']);
  });

  it('no toma como parecida una key pegada al nombre de la clase', () => {
    const found = extractFromTestFile(matcher, 't.py', 'class TestDemo24:');
    expect(found.similar).toEqual([]);
  });
});
