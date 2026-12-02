/**
 * Copias periódicas de la base con la plataforma en uso, con la API de backup de SQLite (ADR-003:
 * con WAL no basta copiar el archivo). Las hace el servicio, dueño de la base, y quedan en una
 * carpeta fuera del clon (`BACKUP_DIR`).
 *
 * Usa `node:sqlite` y no `better-sqlite3`: el supervisor sigue vivo durante las actualizaciones y,
 * con el módulo nativo cargado, `npm ci` no podría reemplazarlo en Windows.
 */
import { existsSync, lstatSync, mkdirSync, readdirSync, renameSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { backup, DatabaseSync } from 'node:sqlite';
import { exigirArchivoPropio } from './base.ts';

const HORA_MS = 60 * 60_000;
export const INTERVALO_MS = 24 * HORA_MS;
/** Ninguna copia vive más que esto, salvo la más reciente. */
export const RETENCION_MS = 14 * 24 * HORA_MS;
export const MAXIMO_COPIAS = 14;

/** Al arrancar se espera a que los servicios hayan abierto y migrado la base. */
export const ESPERA_INICIAL_MS = 10_000;
/** Cada cuánto se mira si toca una copia. */
export const REVISION_MS = 60_000;
export const REINTENTO_MS = HORA_MS;

const NOMBRE =
  /^atalaya-(\d{4}-\d{2}-\d{2})T(\d{2})-(\d{2})-(\d{2})-(\d{3})Z(-antes-de-restaurar)?\.db$/;
/** Restos de una copia cortada a medias. */
const PARCIAL = /^\.atalaya-[\w-]+\.db\.parcial(-journal|-wal|-shm)?$/;

export interface Copia {
  nombre: string;
  /** Momento en que se hizo, tomado del nombre. */
  fecha: number;
  /** La base que había antes de una restauración; no cuenta como copia periódica. */
  previa: boolean;
}

export function nombreDeCopia(ahora: number, previa = false): string {
  const marca = new Date(ahora).toISOString().replace(/[:.]/g, '-');
  return `atalaya-${marca}${previa ? '-antes-de-restaurar' : ''}.db`;
}

export function leerNombre(nombre: string): Copia | null {
  const partes = NOMBRE.exec(nombre);
  if (!partes) return null;
  const [, dia, hora, minuto, segundo, milesimas, previa] = partes;
  const fecha = Date.parse(`${dia}T${hora}:${minuto}:${segundo}.${milesimas}Z`);
  return Number.isNaN(fecha) ? null : { nombre, fecha, previa: previa !== undefined };
}

/** Copias de la carpeta, de la más nueva a la más vieja. Lo que no tiene su nombre no cuenta. */
export function listarCopias(carpeta: string): Copia[] {
  if (!existsSync(carpeta)) return [];
  return readdirSync(carpeta)
    .map(leerNombre)
    .filter((copia) => copia !== null)
    .filter((copia) => lstatSync(join(carpeta, copia.nombre), { throwIfNoEntry: false })?.isFile())
    .sort((a, b) => b.fecha - a.fecha);
}

/** Lanza si el archivo no es una base de Atalaya entera. */
export function validarCopia(ruta: string): void {
  if (!exigirArchivoPropio(ruta)) throw new Error(`No existe ${ruta}.`);
  const db = new DatabaseSync(ruta, { readOnly: true });
  try {
    const filas = db.prepare('PRAGMA integrity_check').all();
    if (filas.length !== 1 || filas[0]?.['integrity_check'] !== 'ok') {
      throw new Error(`${ruta} está dañada: no pasa integrity_check.`);
    }
    const tabla = db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'core_migrations'").get();
    if (!tabla) throw new Error(`${ruta} no es una base de Atalaya.`);
  } finally {
    db.close();
  }
}

function quitarParcial(ruta: string): void {
  for (const sufijo of ['', '-journal', '-wal', '-shm']) rmSync(ruta + sufijo, { force: true });
}

/**
 * Copia la base a la carpeta y devuelve el nombre, o `null` si todavía no hay base. La copia es un
 * solo archivo, sin journal, y solo recibe su nombre final si pasa la validación.
 */
export async function crearCopia(
  base: string,
  carpeta: string,
  { previa = false, ahora = Date.now() } = {},
): Promise<string | null> {
  if (!exigirArchivoPropio(base)) return null;
  mkdirSync(carpeta, { recursive: true });
  const nombre = nombreDeCopia(ahora, previa);
  const parcial = join(carpeta, `.${nombre}.parcial`);
  quitarParcial(parcial);
  try {
    const origen = new DatabaseSync(base, { readOnly: true, timeout: 5000 });
    try {
      await backup(origen, parcial);
    } finally {
      origen.close();
    }
    const copia = new DatabaseSync(parcial);
    try {
      copia.exec('PRAGMA journal_mode = DELETE');
    } finally {
      copia.close();
    }
    validarCopia(parcial);
    renameSync(parcial, join(carpeta, nombre));
  } finally {
    quitarParcial(parcial);
  }
  return nombre;
}

/**
 * Borra las copias de más de 14 días y las que pasen de 14, nunca la más reciente: si el equipo
 * estuvo apagado semanas, sigue quedando una. Solo toca archivos con nombre de copia.
 */
export function depurarCopias(carpeta: string, ahora = Date.now()): string[] {
  const sobran = listarCopias(carpeta)
    .filter(
      (copia, posicion) =>
        posicion > 0 && (posicion >= MAXIMO_COPIAS || ahora - copia.fecha > RETENCION_MS),
    )
    .map((copia) => copia.nombre);
  const parciales = existsSync(carpeta) ? readdirSync(carpeta).filter((n) => PARCIAL.test(n)) : [];
  for (const nombre of [...sobran, ...parciales]) rmSync(join(carpeta, nombre), { force: true });
  return sobran;
}

/** ¿Toca una copia periódica? Una fecha en el futuro (reloj corregido) también cuenta. */
export function copiaVencida(copias: Copia[], ahora = Date.now()): boolean {
  const ultima = copias.find((copia) => !copia.previa);
  return !ultima || Math.abs(ahora - ultima.fecha) >= INTERVALO_MS;
}

/** Margen sobre el intervalo antes de avisar: la copia puede estar por hacerse. */
const MARGEN_AVISO_MS = 2 * HORA_MS;

const fechaLocal = (momento: number) => new Date(momento).toLocaleString('es-AR');

/** Una línea para la consola sobre la última copia periódica. */
export function resumenDeCopias(carpeta: string, ahora = Date.now()): string {
  let copias: Copia[];
  try {
    copias = listarCopias(carpeta);
  } catch (error) {
    return `ATENCIÓN: no se pudo revisar los respaldos en ${carpeta}: ${(error as Error).message}`;
  }
  const ultima = copias.find((copia) => !copia.previa);
  if (!ultima) return `ATENCIÓN: no hay ningún respaldo de la base en ${carpeta}.`;
  const texto = `Último respaldo: ${fechaLocal(ultima.fecha)} (${copias.length} copias en ${carpeta}).`;
  return ahora - ultima.fecha > INTERVALO_MS + MARGEN_AVISO_MS
    ? `ATENCIÓN: respaldo atrasado. ${texto}`
    : texto;
}

export interface OpcionesRespaldador {
  base: string;
  carpeta: string;
  avisar(mensaje: string): void;
  inicio?: number;
}

/** Hace las copias periódicas desde el servicio; el supervisor lo llama en cada ciclo. */
export class Respaldador {
  readonly #opciones: OpcionesRespaldador;
  #proxima: number;
  #enCurso: Promise<void> | null = null;

  constructor(opciones: OpcionesRespaldador) {
    this.#opciones = opciones;
    this.#proxima = (opciones.inicio ?? Date.now()) + ESPERA_INICIAL_MS;
  }

  get ocupado(): boolean {
    return this.#enCurso !== null;
  }

  /** Se cumple cuando no queda ninguna copia en marcha. */
  async terminar(): Promise<void> {
    await this.#enCurso;
  }

  /** `permitido`: no hay una actualización ni una restauración tocando la base. */
  revisar(permitido: boolean, ahora = Date.now()): void {
    if (!permitido || this.#enCurso || ahora < this.#proxima) return;
    this.#proxima = ahora + REVISION_MS;
    this.#enCurso = this.#copiar(ahora).finally(() => (this.#enCurso = null));
  }

  async #copiar(ahora: number): Promise<void> {
    const { base, carpeta, avisar } = this.#opciones;
    try {
      if (!copiaVencida(listarCopias(carpeta), ahora)) return;
      const nombre = await crearCopia(base, carpeta, { ahora });
      if (!nombre) return;
      avisar(`Respaldo de la base: ${nombre}.`);
      const borradas = depurarCopias(carpeta, ahora);
      if (borradas.length > 0) avisar(`Respaldos viejos borrados: ${borradas.length}.`);
    } catch (error) {
      this.#proxima = ahora + REINTENTO_MS;
      avisar(
        `ATENCIÓN: no se pudo respaldar la base en ${carpeta}: ${(error as Error).message}. ` +
          'Se reintenta en una hora.',
      );
    }
  }
}
