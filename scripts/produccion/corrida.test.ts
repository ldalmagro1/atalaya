import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Sistema } from './actualizador.ts';
import { leerAjustes, type Ajustes } from './ajustes.ts';
import { codigoDeSalida, correr } from './corrida.ts';
import { escribirJson, leerSenal } from './coordinacion.ts';
import { guardarEstado, leerEstado } from './estado.ts';

const COMMIT = 'a'.repeat(40);

let raiz: string;
let ajustes: Ajustes;
let mensajes: string[];

beforeEach(() => {
  raiz = mkdtempSync(join(tmpdir(), 'atalaya-corrida-'));
  ajustes = leerAjustes(raiz, {});
  mensajes = [];
});
afterEach(() => rmSync(raiz, { recursive: true, force: true }));

/** Sin nada nuevo en `main`: no hay que pausar ni compilar. */
function sistemaAlDia(): Sistema {
  const sinUsar = () => {
    throw new Error('no debería llamarse');
  };
  return {
    rama: () => 'main',
    hayCambiosLocales: () => false,
    traer: () => undefined,
    commit: () => COMMIT,
    esAncestro: () => true,
    avanzar: sinUsar,
    volver: sinUsar,
    instalarYCompilar: sinUsar,
    respaldarBase: sinUsar,
    restaurarBase: sinUsar,
    pausar: sinUsar,
    comprobarSalud: sinUsar,
  };
}

const entrada = (extra: Partial<Parameters<typeof correr>[0]> = {}) => ({
  ajustes,
  elevado: () => false,
  sistema: sistemaAlDia,
  salida: (mensaje: string) => mensajes.push(mensaje),
  ...extra,
});

describe('correr', () => {
  it('se niega a actualizar como administrador y lo deja en el log', async () => {
    expect(await correr(entrada({ elevado: () => true }))).toBe('error');
    expect(mensajes).toEqual(['No se actualiza como administrador: abre una consola normal.']);
    expect(readFileSync(ajustes.logActualizacion, 'utf8')).toMatch(/como administrador/);
  });

  it('se niega si ya hay una actualización en marcha y no pisa su señal', async () => {
    escribirJson(ajustes.senal, { latido: Date.now(), pausa: null, restaurar: null });
    expect(await correr(entrada())).toBe('error');
    expect(mensajes).toEqual(['Ya hay una actualización en marcha.']);
    expect(leerSenal(ajustes.senal)).not.toBeNull();
  });

  it('sin cambios devuelve «sin-cambios» y libera la señal', async () => {
    guardarEstado(ajustes.estado, { instalado: COMMIT });
    expect(await correr(entrada())).toBe('sin-cambios');
    expect(mensajes.at(-1)).toBe('Resultado: sin-cambios.');
    expect(leerSenal(ajustes.senal)).toBeNull();
    expect(leerEstado(ajustes.estado)).toEqual({ instalado: COMMIT });
  });

  it('un error inesperado se informa como error y también libera la señal', async () => {
    const roto = (): Sistema => ({
      ...sistemaAlDia(),
      rama: () => {
        throw new Error('git no responde');
      },
    });
    expect(await correr(entrada({ sistema: roto }))).toBe('error');
    expect(mensajes.some((mensaje) => mensaje.includes('git no responde'))).toBe(true);
    expect(leerSenal(ajustes.senal)).toBeNull();
  });
});

describe('codigoDeSalida', () => {
  it.each([
    ['sin-cambios', 0],
    ['actualizada', 0],
    ['omitida', 1],
    ['revertida', 1],
    ['error', 1],
  ] as const)('%s sale con %i', (resultado, codigo) => {
    expect(codigoDeSalida(resultado)).toBe(codigo);
  });
});
