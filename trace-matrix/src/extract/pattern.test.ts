import { describe, expect, it } from 'vitest';
import { createIdMatcher, stripAnchors } from './pattern.js';

const matcher = createIdMatcher('^DEMO-\\d+$', 'DEMO');
const keys = (text: string, options?: { underscore?: boolean }) =>
  matcher.scan(text, 'x', options).refs.map((ref) => ref.issueKey);
const similar = (text: string) =>
  matcher.scan(text, 'x').similar.map(({ foundKey, suggestedKey }) => [foundKey, suggestedKey]);

describe('stripAnchors', () => {
  it.each([
    ['^DEMO-\\d+$', 'DEMO-\\d+'],
    ['^(DEMO|OPS)-[0-9]+$', '(DEMO|OPS)-[0-9]+'],
    ['^A-[^0-9]\\$$', 'A-[^0-9]\\$'],
    ['^X-[$^]+$', 'X-[$^]+'],
  ])('%s → %s', (pattern, expected) => {
    expect(stripAnchors(pattern)).toBe(expected);
  });
});

describe('createIdMatcher', () => {
  it('encuentra varias keys en un texto y las pasa a mayúsculas', () => {
    expect(keys('DEMO-1: inicio. Cierra DEMO-2 y demo-3')).toEqual(['DEMO-1', 'DEMO-2', 'DEMO-3']);
  });

  it('cuenta una vez la misma key repetida', () => {
    expect(keys('DEMO-1 y otra vez DEMO-1')).toEqual(['DEMO-1']);
  });

  it('no toma keys pegadas a otras letras o números', () => {
    expect(keys('XDEMO-1 DEMO-12a DEMO-3')).toEqual(['DEMO-3']);
  });

  it('no confunde un código HTTP con un ID', () => {
    expect(keys('Responde HTTP-200')).toEqual([]);
    expect(similar('Responde HTTP-200')).toEqual([]);
  });

  it('acepta el guion bajo solo cuando se pide', () => {
    expect(keys('demo_7-arreglo')).toEqual([]);
    expect(keys('demo_7-arreglo', { underscore: true })).toEqual(['DEMO-7']);
    expect(keys('test_demo_22_paga', { underscore: true })).toEqual(['DEMO-22']);
  });

  it('usa un patrón con varios proyectos', () => {
    const multi = createIdMatcher('^(DEMO|OPS)-[0-9]+$', 'DEMO');
    expect(multi.scan('OPS-4 y DEMO-5', 'x').refs.map((ref) => ref.issueKey)).toEqual([
      'OPS-4',
      'DEMO-5',
    ]);
  });

  it('ignora un patrón que admite el texto vacío', () => {
    const empty = createIdMatcher('^(DEMO-\\d+)?$', 'DEMO');
    expect(empty.scan('nada', 'x').refs).toEqual([]);
  });

  it('guarda la ubicación de cada referencia', () => {
    expect(matcher.scan('DEMO-9', 'title').refs).toEqual([
      { issueKey: 'DEMO-9', location: 'title' },
    ]);
  });
});

describe('keys parecidas', () => {
  it('detecta otro separador, ninguno o una letra de diferencia', () => {
    expect(similar('DEMO_4, DEMO4, DMO-5, DEMOS-6 y DEM0-7')).toEqual([
      ['DEMO_4', 'DEMO-4'],
      ['DMO-5', 'DEMO-5'],
      ['DEMOS-6', 'DEMO-6'],
      ['DEM0-7', 'DEMO-7'],
      ['DEMO4', 'DEMO-4'],
    ]);
  });

  it('no repite como parecida una key que ya cumple el patrón', () => {
    expect(similar('DEMO-4 y demo-5')).toEqual([]);
    expect(matcher.scan('demo_7', 'x', { underscore: true }).similar).toEqual([]);
  });

  it('descarta prefijos lejanos o de una letra', () => {
    expect(similar('ABCD-1, D-2 y OTRO-3')).toEqual([]);
  });

  it('con números en la clave no busca keys sin separador', () => {
    const withDigits = createIdMatcher('^AB2-\\d+$', 'AB2');
    expect(withDigits.scan('AB23 y AB2_4', 'x').similar).toEqual([
      { foundKey: 'AB2_4', suggestedKey: 'AB2-4', location: 'x' },
    ]);
  });

  it('no sugiere una key que el patrón no acepta', () => {
    const narrow = createIdMatcher('^DEMO-[1-9]$', 'DEMO');
    expect(narrow.scan('DEMO_12', 'x').similar).toEqual([]);
  });
});
