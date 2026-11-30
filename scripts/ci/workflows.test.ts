import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const CARPETA = resolve(import.meta.dirname, '..', '..', '.github', 'workflows');

/** Contenido de cada `run:` de un workflow, en una línea o en bloque. */
function bloquesRun(yaml: string): string[] {
  const lineas = yaml.split(/\r?\n/);
  return lineas.flatMap((linea, indice) => {
    const inicio = /^(\s*(?:-\s+)?)(?:run|"run"|'run'):(.*)$/.exec(linea);
    if (!inicio) return [];
    const margen = inicio[1]!.length;
    const bloque = [inicio[2]!];
    for (const siguiente of lineas.slice(indice + 1)) {
      if (siguiente.trim() !== '' && siguiente.search(/\S/) <= margen) break;
      bloque.push(siguiente);
    }
    return [bloque.join('\n')];
  });
}

/**
 * Lista de permitidos: en un `run:` solo se interpola la matriz, que fija el propio workflow.
 * Cualquier otro dato (como los del PR) se pasa por `env:`.
 */
function interpolacionesPeligrosas(yaml: string): string[] {
  return bloquesRun(yaml).flatMap((bloque) =>
    Array.from(bloque.matchAll(/\$\{\{([\s\S]*?)(?:\}\}|$)/g), (m) => m[1]!.trim()).filter(
      (expresion) => !/^matrix\.[\w-]+$/.test(expresion),
    ),
  );
}

describe('workflows de GitHub Actions', () => {
  const archivos = readdirSync(CARPETA).filter((archivo) => /\.ya?ml$/.test(archivo));
  const leer = (archivo: string) => readFileSync(join(CARPETA, archivo), 'utf8');

  it.each(archivos)('%s no interpola datos ajenos dentro de run:', (archivo) => {
    expect(interpolacionesPeligrosas(leer(archivo))).toEqual([]);
  });

  it.each(archivos)('%s no usa pull_request_target', (archivo) => {
    expect(leer(archivo).replace(/#.*$/gm, '')).not.toContain('pull_request_target');
  });

  it.each(archivos)('%s fija cada acción por SHA', (archivo) => {
    const acciones = Array.from(leer(archivo).matchAll(/\buses:\s*(\S+)/g), (m) => m[1]!);
    expect(acciones.filter((accion) => !/@[0-9a-f]{40}$/.test(accion))).toEqual([]);
  });

  it('el detector encuentra la interpolación en una línea y en un bloque', () => {
    const yaml = [
      'steps:',
      '  - run: echo "${{ github.event.pull_request.title }}"',
      '  - name: bloque',
      '    run: |',
      '      echo ok',
      '',
      '      echo "${{ github.head_ref }}"',
      '    env:',
      '      TITULO: ${{ github.event.pull_request.title }}',
      '  - run: npm run ${{ matrix.script }}',
    ].join('\n');
    expect(interpolacionesPeligrosas(yaml)).toEqual([
      'github.event.pull_request.title',
      'github.head_ref',
    ]);
  });
});
