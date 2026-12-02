import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { revisarPullRequest, SECCIONES, type PullRequest } from './convenciones.ts';

const PLANTILLA = readFileSync(
  resolve(import.meta.dirname, '..', '..', '.github', 'PULL_REQUEST_TEMPLATE.md'),
  'utf8',
).replaceAll('\r\n', '\n');
const completa = PLANTILLA.replace('ATAL-N', 'ATAL-12').replace(
  '<!-- Qué cambia y por qué. -->',
  'Suma la vista.',
);
const correcto: PullRequest = {
  titulo: 'ATAL-12: sumar la vista',
  rama: 'ATAL-12-sumar-la-vista',
  // GitHub envía la descripción con finales de línea de Windows.
  cuerpo: completa.replaceAll('\n', '\r\n'),
  autor: 'persona',
  commits: ['ATAL-12: sumar la vista\n\nDetalle.\n'],
};
const revisar = (cambios: Partial<PullRequest>) => revisarPullRequest({ ...correcto, ...cambios });

describe('revisarPullRequest', () => {
  it('acepta un PR correcto', () => {
    expect(revisar({})).toEqual([]);
  });

  it('acepta un fix sin historia', () => {
    expect(
      revisar({
        titulo: 'FIX-01: ordenar la configuración',
        rama: 'fix-01-ordenar-la-configuracion',
        cuerpo: completa.replace('ATAL-12', 'FIX-01'),
        commits: ['FIX-01: ordenar la configuración'],
      }),
    ).toEqual([]);
  });

  it('exime a Dependabot', () => {
    expect(
      revisar({
        autor: 'dependabot[bot]',
        titulo: 'Bump zod',
        rama: 'dependabot/npm_and_yarn/zod',
        cuerpo: '',
        commits: ['Bump zod'],
      }),
    ).toEqual([]);
  });

  it.each<[string, Partial<PullRequest>, RegExp]>([
    ['título sin ATAL-N', { titulo: 'sumar la vista' }, /título/],
    ['título sin mensaje', { titulo: 'ATAL-12: ' }, /título/],
    ['rama fuera de patrón', { rama: 'feature/vista' }, /rama/],
    ['rama con mayúsculas', { rama: 'ATAL-12-Vista' }, /rama/],
    ['números distintos', { rama: 'ATAL-13-otra' }, /ATAL-12 .*ATAL-13/],
    ['plantilla sin completar', { cuerpo: PLANTILLA }, /Historia/],
    ['sin descripción', { cuerpo: '' }, /Faltan secciones/],
    ['Resumen vacío', { cuerpo: completa.replace('Suma la vista.', '') }, /Resumen/],
    [
      'Resumen con el comentario',
      { cuerpo: completa.replace('Suma la vista.', '<!-- Qué cambia y por qué. -->') },
      /Resumen/,
    ],
    ['rama de fix en mayúsculas', { rama: 'FIX-01-algo' }, /rama/],
    ['fix con números distintos', { titulo: 'FIX-01: x', rama: 'fix-02-x' }, /FIX-01 .*FIX-02/],
    ['fix en una rama de historia', { titulo: 'FIX-12: x' }, /FIX-12 .*ATAL-12/],
    ['commit sin prefijo', { commits: ['arreglo'] }, /no empieza/],
    [
      'commit con coautor',
      { commits: ['ATAL-12: x\n\nCo-Authored-By: Alguien <a@example.com>'] },
      /Co-Authored-By/,
    ],
  ])('falla con %s', (_, cambios, esperado) => {
    expect(revisar(cambios).join('\n')).toMatch(esperado);
  });

  it('las secciones exigidas son las de la plantilla', () => {
    expect(Array.from(PLANTILLA.matchAll(/^## (.+)$/gm), (m) => m[1])).toEqual(SECCIONES);
  });
});
