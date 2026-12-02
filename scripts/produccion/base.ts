/**
 * Respaldo de la base por copia de archivos. Solo es válido con los servicios detenidos: se copian
 * la base y su journal WAL juntos.
 */
import {
  constants,
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  rmSync,
} from 'node:fs';
import { basename, dirname, join } from 'node:path';

const SUFIJOS = ['', '-wal', '-shm'];

/**
 * La base está en una carpeta donde escribe el servicio, y la copia la hace otra cuenta con más
 * permisos: un enlace plantado ahí no debe llevar la lectura ni la escritura a otro archivo.
 */
function exigirCarpetaPropia(ruta: string): void {
  if (lstatSync(dirname(ruta), { throwIfNoEntry: false })?.isSymbolicLink()) {
    throw new Error(`${dirname(ruta)} es un enlace: revísalo.`);
  }
}

/** `false` si no existe; lanza si es un enlace o no es un archivo común. */
export function exigirArchivoPropio(ruta: string): boolean {
  exigirCarpetaPropia(ruta);
  const datos = lstatSync(ruta, { throwIfNoEntry: false });
  if (!datos) return false;
  if (!datos.isFile() || datos.nlink > 1) {
    throw new Error(`${ruta} es un enlace o no es un archivo común: revísalo.`);
  }
  return true;
}

/** Copia la base a una carpeta nueva y conserva los últimos `conservar` respaldos. */
export function respaldarBase(
  base: string,
  carpeta: string,
  etiqueta: string,
  conservar = 5,
): string | null {
  if (!existsSync(base)) return null;
  const marca = new Date().toISOString().replace(/[:.]/g, '-');
  const destino = join(carpeta, `${marca}-${etiqueta}`);
  mkdirSync(destino, { recursive: true });
  for (const sufijo of SUFIJOS) {
    if (exigirArchivoPropio(base + sufijo)) {
      copyFileSync(base + sufijo, join(destino, basename(base) + sufijo));
    }
  }
  const anteriores = readdirSync(carpeta).sort().slice(0, -conservar);
  for (const viejo of anteriores) rmSync(join(carpeta, viejo), { recursive: true, force: true });
  return destino;
}

/** Deja la base como en el respaldo; con `null` (no había base) la borra. */
export function restaurarBase(base: string, respaldo: string | null): void {
  // Se comprueba antes de borrar nada.
  if (respaldo !== null && !existsSync(join(respaldo, basename(base)))) {
    throw new Error(`El respaldo ${respaldo} no tiene la base.`);
  }
  exigirCarpetaPropia(base);
  for (const sufijo of SUFIJOS) rmSync(base + sufijo, { force: true });
  if (respaldo === null) return;
  for (const sufijo of SUFIJOS) {
    const copia = join(respaldo, basename(base) + sufijo);
    // `EXCL`: si alguien volvió a poner algo en el destino, falla en lugar de escribir a través.
    if (existsSync(copia)) copyFileSync(copia, base + sufijo, constants.COPYFILE_EXCL);
  }
}
