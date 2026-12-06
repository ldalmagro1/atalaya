import { existsSync, readFileSync } from 'node:fs';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { parseEnv } from 'node:util';

/** Raíz del repositorio: `scripts/produccion` → `..` → `..`. */
export const RAIZ = resolve(import.meta.dirname, '..', '..');

export interface Ajustes {
  raiz: string;
  /** Base única; una ruta relativa se resuelve desde la raíz, como en los servicios. */
  base: string;
  puertoGateway: number;
  /*
   * Git ignora `data/` y `operacion/`. El servicio solo puede escribir en `data/`; la
   * actualización, además, en `operacion/actualizador/`; `operacion/control/` es del usuario.
   */
  logs: string;
  /**
   * Archivo del instalador que el servicio no puede borrar: con él, `data/` nunca queda vacía y no
   * se puede convertir en un enlace (un junction exige una carpeta vacía).
   */
  ancla: string;
  /** Lo que informa el servicio. */
  informe: string;
  respaldos: string;
  estado: string;
  /** Latido y pausa de la actualización en marcha. */
  senal: string;
  /** Cuándo revisó la tarea por última vez y qué pedido atendió. */
  agenda: string;
  logActualizacion: string;
  cacheNpm: string;
  /** Si existe, el servicio queda detenido a pedido del usuario. */
  marcaDetenido: string;
  /** Pedido de actualización manual. */
  pedido: string;
  /** Copias periódicas de la base (`BACKUP_DIR`), fuera del clon. */
  copias: string;
  /** Pedido de restaurar una copia, que deja el usuario. */
  pedidoCopia: string;
  /** Cómo va esa restauración; lo escribe el servicio. */
  restauracion: string;
  /** Hora (HH:MM) de la corrida diaria de la actualización (`UPDATE_TIME`, por defecto 04:00). */
  horaActualizacion: string;
}

/** ¿`ruta` es `carpeta` o está adentro? */
function dentro(carpeta: string, ruta: string): boolean {
  const camino = relative(carpeta, ruta);
  return camino !== '..' && !camino.startsWith(`..${sep}`) && !isAbsolute(camino);
}

/**
 * Lee solo `DB_PATH`, `GATEWAY_PORT`, `BACKUP_DIR` y `UPDATE_TIME`, con la misma precedencia que los servicios (el entorno
 * gana sobre el `.env`). No carga el `.env` en `process.env`: los secretos no pasan por aquí.
 */
export function leerAjustes(raiz = RAIZ, env: NodeJS.ProcessEnv = process.env): Ajustes {
  const archivo = join(raiz, '.env');
  const delArchivo = existsSync(archivo) ? parseEnv(readFileSync(archivo, 'utf8')) : {};
  const leer = (nombre: string) => env[nombre] ?? delArchivo[nombre];

  const puertoGateway = Number(leer('GATEWAY_PORT') || 3001);
  if (!Number.isInteger(puertoGateway) || puertoGateway < 1 || puertoGateway > 65535) {
    throw new Error('GATEWAY_PORT: debe ser un puerto válido');
  }
  // Fuera del clon: borrar o rehacer la instalación no se lleva las copias.
  const copias = resolve(raiz, leer('BACKUP_DIR') || `${resolve(raiz)}-respaldos`);
  if (dentro(raiz, copias) || dentro(copias, raiz)) {
    throw new Error('BACKUP_DIR: debe ser una carpeta fuera del clon y que no lo contenga');
  }
  // Sin validar acá: solo la usa `actualizar.ts` (`ultimoHorario` la comprueba) y un valor mal
  // escrito no tiene que impedir iniciar el servicio ni restaurar una copia.
  const horaActualizacion = (leer('UPDATE_TIME') || '04:00').trim();
  const datos = join(raiz, 'data');
  const actualizador = join(raiz, 'operacion', 'actualizador');
  const control = join(raiz, 'operacion', 'control');
  return {
    raiz,
    base: resolve(raiz, leer('DB_PATH') || './data/atalaya.db'),
    puertoGateway,
    logs: join(datos, 'logs'),
    ancla: join(datos, 'ancla.txt'),
    informe: join(datos, 'servicio.json'),
    respaldos: join(actualizador, 'respaldos'),
    estado: join(actualizador, 'estado.json'),
    senal: join(actualizador, 'senal.json'),
    agenda: join(actualizador, 'agenda.json'),
    logActualizacion: join(actualizador, 'actualizacion.log'),
    cacheNpm: join(actualizador, 'cache-npm'),
    marcaDetenido: join(control, 'detenido'),
    pedido: join(control, 'pedido.json'),
    copias,
    pedidoCopia: join(control, 'restauracion.json'),
    restauracion: join(datos, 'restauracion.json'),
    horaActualizacion,
  };
}
