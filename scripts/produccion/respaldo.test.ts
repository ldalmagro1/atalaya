import {
  existsSync,
  linkSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { leerAjustes } from './ajustes.ts';
import { Coordinador, escribirJson } from './coordinacion.ts';
import {
  copiaVencida,
  crearCopia,
  depurarCopias,
  ESPERA_INICIAL_MS,
  INTERVALO_MS,
  leerNombre,
  listarCopias,
  MAXIMO_COPIAS,
  nombreDeCopia,
  REINTENTO_MS,
  Respaldador,
  resumenDeCopias,
  RETENCION_MS,
} from './respaldo.ts';
import {
  CARPETA_DESCARTADA,
  leerPedidoDeCopia,
  leerResultado,
  Restaurador,
  restaurarEnCarpeta,
  VIGENCIA_PEDIDO_MS,
  type OpcionesRestaurador,
} from './restauracion.ts';
import { Supervisor } from './supervisor.ts';

const DIA_MS = 24 * 60 * 60_000;
const AHORA = Date.parse('2026-12-02T12:00:00.000Z');

let raiz: string;
let base: string;
let copias: string;
let abiertas: DatabaseSync[];

beforeEach(() => {
  raiz = mkdtempSync(join(tmpdir(), 'atalaya-resp-'));
  base = join(raiz, 'data', 'atalaya.db');
  copias = join(raiz, 'respaldos');
  mkdirSync(join(raiz, 'data'));
  abiertas = [];
});
afterEach(() => {
  for (const db of abiertas) if (db.isOpen) db.close();
  rmSync(raiz, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
});

/** Una base como la de Atalaya, en WAL, que queda abierta como con la plataforma en uso. */
function crearBase(dato = 'uno', ruta = base): DatabaseSync {
  const db = new DatabaseSync(ruta);
  abiertas.push(db);
  db.exec(`PRAGMA journal_mode = WAL;
    CREATE TABLE core_migrations (service TEXT, name TEXT);
    CREATE TABLE gateway_repos (dato TEXT);`);
  db.prepare('INSERT INTO gateway_repos VALUES (?)').run(dato);
  return db;
}

function datos(ruta: string): string[] {
  const db = new DatabaseSync(ruta, { readOnly: true });
  try {
    return db
      .prepare('SELECT dato FROM gateway_repos ORDER BY rowid')
      .all()
      .map((fila) => String(fila['dato']));
  } finally {
    db.close();
  }
}

/** Copias de mentira: para la retención solo importa el nombre. */
function sembrar(...edadesEnDias: number[]): void {
  mkdirSync(copias, { recursive: true });
  for (const dias of edadesEnDias) {
    writeFileSync(join(copias, nombreDeCopia(AHORA - dias * DIA_MS)), 'x');
  }
}
const edades = () => listarCopias(copias).map((copia) => (AHORA - copia.fecha) / DIA_MS);

describe('crearCopia', () => {
  it('copia una base en uso, con lo que está en el journal, en un solo archivo', async () => {
    const db = crearBase();
    db.exec("INSERT INTO gateway_repos VALUES ('dos')");
    const nombre = (await crearCopia(base, copias, { ahora: AHORA }))!;
    expect(readdirSync(copias)).toEqual([nombre]);
    expect(datos(join(copias, nombre))).toEqual(['uno', 'dos']);
  });

  it('también con los servicios detenidos', async () => {
    crearBase().close();
    const nombre = (await crearCopia(base, copias))!;
    expect(datos(join(copias, nombre))).toEqual(['uno']);
  });

  it('sin base no hace nada', async () => {
    expect(await crearCopia(base, copias)).toBeNull();
    expect(existsSync(copias)).toBe(false);
  });

  it('no deja nada si la base está dañada o no es de Atalaya', async () => {
    writeFileSync(base, 'esto no es SQLite '.repeat(100));
    await expect(crearCopia(base, copias)).rejects.toThrow();
    rmSync(base);
    const ajena = new DatabaseSync(base);
    ajena.exec('CREATE TABLE otra (x)');
    ajena.close();
    await expect(crearCopia(base, copias)).rejects.toThrow(/no es una base de Atalaya/);
    expect(readdirSync(copias)).toEqual([]);
  });

  it('no copia a través de un enlace duro', async () => {
    const ajeno = join(raiz, 'ajeno.db');
    crearBase('secreto', ajeno).close();
    linkSync(ajeno, base);
    await expect(crearCopia(base, copias)).rejects.toThrow(/enlace/);
  });
});

describe('retención', () => {
  it('el nombre lleva la fecha y distingue la base previa a una restauración', () => {
    expect(leerNombre(nombreDeCopia(AHORA))).toMatchObject({ fecha: AHORA, previa: false });
    expect(leerNombre(nombreDeCopia(AHORA, true))).toMatchObject({ fecha: AHORA, previa: true });
    expect(leerNombre('../atalaya.db')).toBeNull();
    expect(leerNombre('atalaya.db')).toBeNull();
  });

  it('borra lo que tiene más de 14 días', () => {
    sembrar(0, 5, 13.9, 14.1, 60);
    depurarCopias(copias, AHORA);
    expect(edades()).toEqual([0, 5, 13.9]);
    expect(RETENCION_MS).toBe(14 * DIA_MS);
  });

  it('nunca conserva más de 14, contando las previas a una restauración', () => {
    sembrar(...Array.from({ length: 16 }, (_, n) => n / 2));
    writeFileSync(join(copias, nombreDeCopia(AHORA - 60_000, true)), 'x');
    depurarCopias(copias, AHORA);
    expect(listarCopias(copias)).toHaveLength(MAXIMO_COPIAS);
  });

  it('nunca borra la más reciente, aunque sea vieja', () => {
    sembrar(30, 40);
    depurarCopias(copias, AHORA);
    expect(edades()).toEqual([30]);
  });

  it('no toca archivos ajenos y sí los restos de una copia cortada', () => {
    sembrar(0, 30);
    const resto = `.${nombreDeCopia(AHORA)}.parcial`;
    for (const nombre of ['ancla.txt', 'notas.db', 'atalaya.db', resto]) {
      writeFileSync(join(copias, nombre), 'x');
    }
    depurarCopias(copias, AHORA);
    expect(readdirSync(copias).sort()).toEqual(
      ['ancla.txt', 'atalaya.db', 'notas.db', nombreDeCopia(AHORA)].sort(),
    );
  });

  it('toca una copia por día; una previa a restaurar no cuenta', () => {
    const copia = (antes: number, previa = false) => ({
      nombre: 'x',
      fecha: AHORA - antes,
      previa,
    });
    expect(copiaVencida([], AHORA)).toBe(true);
    expect(copiaVencida([copia(INTERVALO_MS - 1000)], AHORA)).toBe(false);
    expect(copiaVencida([copia(INTERVALO_MS)], AHORA)).toBe(true);
    expect(copiaVencida([copia(0, true)], AHORA)).toBe(true);
    expect(copiaVencida([copia(-2 * INTERVALO_MS)], AHORA)).toBe(true);
  });

  it('resume la última copia y avisa si falta o está atrasada', () => {
    expect(resumenDeCopias(copias, AHORA)).toMatch(/ATENCIÓN: no hay ningún respaldo/);
    sembrar(0.5);
    expect(resumenDeCopias(copias, AHORA)).toMatch(/^Último respaldo/);
    expect(resumenDeCopias(copias, AHORA + 2 * DIA_MS)).toMatch(/ATENCIÓN: respaldo atrasado/);
  });
});

describe('Respaldador', () => {
  const listo = AHORA + ESPERA_INICIAL_MS;
  function crear(avisos: string[] = [], carpeta = copias) {
    return new Respaldador({ base, carpeta, avisar: (m) => avisos.push(m), inicio: AHORA });
  }
  async function revisar(respaldador: Respaldador, ahora: number, permitido = true) {
    respaldador.revisar(permitido, ahora);
    await respaldador.terminar();
  }

  it('hace la primera copia tras la espera inicial y otra al día siguiente', async () => {
    crearBase();
    const respaldador = crear();
    await revisar(respaldador, AHORA);
    expect(listarCopias(copias)).toHaveLength(0);
    await revisar(respaldador, listo);
    await revisar(respaldador, listo + 60_000);
    expect(listarCopias(copias)).toHaveLength(1);
    await revisar(respaldador, listo + INTERVALO_MS);
    expect(listarCopias(copias)).toHaveLength(2);
  });

  it('no copia mientras hay una actualización', async () => {
    crearBase();
    await revisar(crear(), listo, false);
    expect(listarCopias(copias)).toHaveLength(0);
  });

  it('borra las viejas solo después de una copia buena', async () => {
    sembrar(30, 40);
    writeFileSync(base, 'dañada '.repeat(100));
    const avisos: string[] = [];
    const respaldador = crear(avisos);
    await revisar(respaldador, listo);
    expect(listarCopias(copias)).toHaveLength(2);
    expect(avisos.join()).toMatch(/ATENCIÓN: no se pudo respaldar/);

    rmSync(base);
    crearBase();
    await revisar(respaldador, listo + REINTENTO_MS - 1);
    expect(listarCopias(copias)).toHaveLength(2);
    await revisar(respaldador, listo + REINTENTO_MS);
    expect(listarCopias(copias)).toHaveLength(1);
  });

  it('si no puede escribir la carpeta, lo avisa y no se cae', async () => {
    crearBase();
    writeFileSync(join(raiz, 'ocupado'), 'x');
    const avisos: string[] = [];
    await revisar(crear(avisos, join(raiz, 'ocupado')), listo);
    expect(avisos.join()).toMatch(/Se reintenta en una hora/);
  });

  it('la pausa de la actualización no se confirma con una copia en marcha', () => {
    let ocupado = true;
    const supervisor = new Supervisor({
      servicios: [],
      lanzar: () => {
        throw new Error('sin servicios');
      },
      detenidoPorUsuario: () => false,
      avisar: () => {},
    });
    const coordinador = new Coordinador(supervisor, () => {}, { ocupado: () => ocupado });
    const senal = { latido: AHORA, pausa: 'p1', restaurar: null };
    expect(coordinador.revisar(senal, false).pausa).toBeNull();
    ocupado = false;
    expect(coordinador.revisar(senal, false).pausa).toBe('p1');
  });
});

describe('restaurar en una carpeta nueva', () => {
  it('deja la copia como atalaya.db y no pisa una base', async () => {
    crearBase();
    const copia = join(copias, (await crearCopia(base, copias))!);
    const destino = restaurarEnCarpeta(copia, join(raiz, 'nueva'));
    expect(destino).toBe(join(raiz, 'nueva', 'atalaya.db'));
    expect(datos(destino)).toEqual(['uno']);
    expect(() => restaurarEnCarpeta(copia, join(raiz, 'nueva'))).toThrow(/Ya existe/);
    expect(() => restaurarEnCarpeta(copia, join(raiz, 'data'))).toThrow(/Ya existe/);
  });

  it('rechaza una copia dañada sin crear nada', () => {
    mkdirSync(copias);
    writeFileSync(join(copias, 'rota.db'), 'x'.repeat(200));
    expect(() => restaurarEnCarpeta(join(copias, 'rota.db'), join(raiz, 'nueva'))).toThrow();
    expect(existsSync(join(raiz, 'nueva'))).toBe(false);
  });
});

describe('pedido y resultado de restauración', () => {
  const copia = nombreDeCopia(AHORA);
  const ruta = () => join(raiz, 'pedido.json');

  it('solo acepta un pedido reciente con el nombre de una copia', () => {
    escribirJson(ruta(), { id: 'p1', copia, momento: AHORA });
    expect(leerPedidoDeCopia(ruta(), AHORA)).toMatchObject({ id: 'p1', copia });
    expect(leerPedidoDeCopia(ruta(), AHORA + VIGENCIA_PEDIDO_MS)).toBeNull();
    escribirJson(ruta(), { id: 'p1', copia: `../${copia}`, momento: AHORA });
    expect(leerPedidoDeCopia(ruta(), AHORA)).toBeNull();
    escribirJson(ruta(), { id: 'a b', copia, momento: AHORA });
    expect(leerPedidoDeCopia(ruta(), AHORA)).toBeNull();
  });

  it('sanea el texto del resultado', () => {
    escribirJson(ruta(), { id: 'p1', estado: 'hecha', detalle: '\u001b[2Jlisto' });
    expect(leerResultado(ruta())?.detalle).toBe(' [2Jlisto');
    escribirJson(ruta(), { id: 'p1', estado: 'inventado' });
    expect(leerResultado(ruta())).toBeNull();
  });
});

describe('Restaurador', () => {
  let copia: string;

  beforeEach(async () => {
    const db = crearBase('de la copia');
    copia = (await crearCopia(base, copias, { ahora: Date.now() - DIA_MS }))!;
    db.exec("DELETE FROM gateway_repos; INSERT INTO gateway_repos VALUES ('actual')");
    db.close();
  });

  function preparar(extra: Partial<OpcionesRestaurador> = {}) {
    const pasos: string[] = [];
    const opciones: OpcionesRestaurador = {
      base,
      carpeta: copias,
      resultado: join(raiz, 'data', 'restauracion.json'),
      avisar: () => {},
      pausar: async () => void pasos.push('pausar'),
      reanudar: () => void pasos.push('reanudar'),
      detenidoPorUsuario: () => false,
      comprobarSalud: vi.fn(async () => null),
      esperarCopia: async () => {},
      ...extra,
    };
    const restaurador = new Restaurador(opciones);
    const pedir = async (id = 'p1', nombre = copia, bloqueado = false) => {
      restaurador.revisar({ id, copia: nombre, momento: Date.now() }, bloqueado);
      await restaurador.terminar();
      return leerResultado(opciones.resultado)!;
    };
    return { restaurador, pasos, pedir, opciones };
  }
  const previas = () => listarCopias(copias).filter((c) => c.previa);

  it('detiene, guarda la base actual, restaura y comprueba', async () => {
    const { pasos, pedir } = preparar();
    expect(await pedir()).toMatchObject({ id: 'p1', estado: 'hecha' });
    expect(pasos).toEqual(['pausar', 'reanudar']);
    expect(datos(base)).toEqual(['de la copia']);
    expect(datos(join(copias, previas()[0]!.nombre))).toEqual(['actual']);
  });

  it('si la plataforma no responde bien, vuelve a la base anterior', async () => {
    const { pasos, pedir } = preparar({ comprobarSalud: async () => 'el gateway no responde' });
    expect(await pedir()).toMatchObject({ estado: 'revertida' });
    expect(pasos).toEqual(['pausar', 'reanudar', 'pausar', 'reanudar']);
    expect(datos(base)).toEqual(['actual']);
  });

  it('restaura sobre una base dañada y aparta sus archivos', async () => {
    writeFileSync(base, 'dañada '.repeat(100));
    const { pedir } = preparar();
    expect(await pedir()).toMatchObject({ estado: 'hecha' });
    expect(datos(base)).toEqual(['de la copia']);
    expect(existsSync(join(raiz, 'data', CARPETA_DESCARTADA, 'atalaya.db'))).toBe(true);
  });

  it('atiende cada pedido una sola vez, también tras reiniciar', async () => {
    const primero = preparar();
    await primero.pedir();
    const segundo = preparar();
    await segundo.pedir('p1');
    expect(segundo.pasos).toEqual([]);
  });

  it('rechaza sin tocar nada durante una actualización o con una copia que no está', async () => {
    const { pasos, pedir } = preparar();
    expect(await pedir('p1', copia, true)).toMatchObject({ estado: 'rechazada' });
    expect(await pedir('p2', nombreDeCopia(AHORA))).toMatchObject({ estado: 'rechazada' });
    expect(pasos).toEqual([]);
    expect(datos(base)).toEqual(['actual']);
  });

  it('si el usuario lo detuvo, restaura sin comprobar el arranque', async () => {
    const comprobarSalud = vi.fn(async () => 'no corre');
    const { pedir } = preparar({ detenidoPorUsuario: () => true, comprobarSalud });
    expect(await pedir()).toMatchObject({ estado: 'hecha' });
    expect(comprobarSalud).not.toHaveBeenCalled();
  });

  it('una restauración cortada se informa y no se repite', async () => {
    escribirJson(join(raiz, 'data', 'restauracion.json'), {
      id: 'p1',
      estado: 'en-curso',
      detalle: '',
    });
    const { pasos, pedir } = preparar();
    expect(await pedir('p1')).toMatchObject({ estado: 'error' });
    expect(pasos).toEqual([]);
  });
});

describe('BACKUP_DIR', () => {
  const clon = () => join(raiz, 'clon');

  it('por defecto es una carpeta hermana del clon', () => {
    expect(leerAjustes(clon(), {}).copias).toBe(`${clon()}-respaldos`);
    expect(leerAjustes(clon(), { BACKUP_DIR: copias }).copias).toBe(copias);
  });

  it.each(['.', './data/copias', '..'])(
    'rechaza «%s», dentro del clon o que lo contiene',
    (ruta) => {
      expect(() => leerAjustes(clon(), { BACKUP_DIR: ruta })).toThrow(/BACKUP_DIR/);
    },
  );
});
