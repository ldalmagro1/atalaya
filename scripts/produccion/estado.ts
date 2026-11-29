import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

/** Actualización a medio hacer: si el proceso muere, con esto se vuelve atrás. */
export interface EnCurso {
  anterior: string;
  nuevo: string;
  /** Carpeta del respaldo; `null` si no había base; ausente si todavía no se respaldó. */
  respaldo?: string | null;
  /** La versión nueva llegó a arrancar y pudo migrar la base. */
  arrancado: boolean;
}

export interface Estado {
  /** Último commit instalado y comprobado. */
  instalado?: string;
  /** Último commit que falló: la actualización diaria no lo reintenta. */
  fallido?: string;
  enCurso?: EnCurso;
}

export function leerEstado(ruta: string): Estado {
  if (!existsSync(ruta)) return {};
  try {
    return JSON.parse(readFileSync(ruta, 'utf8')) as Estado;
  } catch {
    throw new Error(`El archivo ${ruta} está dañado: revísalo o bórralo.`);
  }
}

/** Escribe y renombra, para que un corte no deje el archivo a medias. */
export function guardarEstado(ruta: string, estado: Estado): void {
  mkdirSync(dirname(ruta), { recursive: true });
  writeFileSync(`${ruta}.tmp`, `${JSON.stringify(estado, null, 2)}\n`);
  renameSync(`${ruta}.tmp`, ruta);
}
