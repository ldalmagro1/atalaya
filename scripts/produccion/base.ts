/**
 * Respaldo de la base por copia de archivos. Solo es válido con los servicios detenidos: se copian
 * la base y su journal WAL juntos.
 */
import { copyFileSync, existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { basename, join } from 'node:path';

const SUFIJOS = ['', '-wal', '-shm'];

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
    if (existsSync(base + sufijo)) {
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
  for (const sufijo of SUFIJOS) rmSync(base + sufijo, { force: true });
  if (respaldo === null) return;
  for (const sufijo of SUFIJOS) {
    const copia = join(respaldo, basename(base) + sufijo);
    if (existsSync(copia)) copyFileSync(copia, base + sufijo);
  }
}
