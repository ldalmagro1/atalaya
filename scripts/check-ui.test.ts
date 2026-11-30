import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { revisarInterfaz } from './check-ui.ts';

let carpeta: string;
beforeEach(() => {
  carpeta = mkdtempSync(join(tmpdir(), 'atalaya-ui-'));
});
afterEach(() => rmSync(carpeta, { recursive: true, force: true }));

const revisar = (texto: string) => {
  writeFileSync(join(carpeta, 'Vista.tsx'), texto);
  return revisarInterfaz(carpeta);
};

describe('revisarInterfaz', () => {
  it.each([
    'text-xs',
    'text-lg',
    'text-6xl',
    'text-9xl',
    'font-medium',
    'font-semibold',
    'font-light',
    'font-thin',
    'font-extrabold',
    'font-black',
    'font-sans',
    'rehype-raw',
    'dangerouslySetInnerHTML',
  ])('falla con %s', (prohibido) => {
    expect(revisar(`\n<p className="md:${prohibido}">`)).toMatchObject([
      { archivo: 'Vista.tsx', linea: 2, texto: prohibido },
    ]);
  });

  it('permite las clases del sistema y las que solo se parecen', () => {
    expect(
      revisar('text-sm text-5xl font-bold font-normal font-github context-xs text-large'),
    ).toEqual([]);
  });

  it('el código actual de la web cumple las reglas', () => {
    expect(revisarInterfaz(resolve(import.meta.dirname, '..', 'web', 'src'))).toEqual([]);
  });
});
