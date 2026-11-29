import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseEnv } from 'node:util';

/** Raíz del repositorio: `scripts/produccion` → `..` → `..`. */
export const RAIZ = resolve(import.meta.dirname, '..', '..');

export interface Ajustes {
  raiz: string;
  /** Base única; una ruta relativa se resuelve desde la raíz, como en los servicios. */
  base: string;
  puertoGateway: number;
  /** Todo lo que sigue vive en `data/`, que Git ignora. */
  logs: string;
  respaldos: string;
  estado: string;
  /** Si existe, el servicio queda detenido a pedido del usuario. */
  marcaDetenido: string;
}

/**
 * Lee solo `DB_PATH` y `GATEWAY_PORT`, con la misma precedencia que los servicios (el entorno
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
  const datos = join(raiz, 'data');
  return {
    raiz,
    base: resolve(raiz, leer('DB_PATH') || './data/atalaya.db'),
    puertoGateway,
    logs: join(datos, 'logs'),
    respaldos: join(datos, 'respaldos'),
    estado: join(datos, 'actualizacion.json'),
    marcaDetenido: join(datos, 'detenido'),
  };
}
