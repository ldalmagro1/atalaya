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

/** Intentos seguidos de deshacer una actualización cortada que fallaron. */
export interface RecuperacionFallida {
  fallos: number;
  /** Motivo del último fallo, en una línea. */
  error: string;
}

export interface Estado {
  /** Último commit instalado y comprobado. */
  instalado?: string;
  /** Último commit que falló; solo informa, `npm run actualizar` lo reintenta. */
  fallido?: string;
  enCurso?: EnCurso;
  /** Se borra cuando la recuperación termina. */
  recuperacionFallida?: RecuperacionFallida;
}

/** Con tantos fallos seguidos (a 10 minutos cada uno, unos 30), el servicio avisa que está bloqueado. */
export const FALLOS_PARA_BLOQUEO = 3;
const LARGO_MAXIMO_ERROR = 300;

/** Suma un fallo de recuperación, guardando solo la primera línea del motivo. */
export function conFalloDeRecuperacion(estado: Estado, motivo: string): Estado {
  const linea = motivo.split(/\r?\n/).find((texto) => texto.trim() !== '') ?? 'sin detalle';
  return {
    ...estado,
    recuperacionFallida: {
      fallos: (estado.recuperacionFallida?.fallos ?? 0) + 1,
      error: linea.trim().slice(0, LARGO_MAXIMO_ERROR),
    },
  };
}

/** Lo que el servicio informa cuando la recuperación no avanza; `null` si todavía no hay motivo. */
export function bloqueoDe(estado: Estado): RecuperacionFallida | null {
  const { enCurso, recuperacionFallida } = estado;
  return enCurso && recuperacionFallida && recuperacionFallida.fallos >= FALLOS_PARA_BLOQUEO
    ? recuperacionFallida
    : null;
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
  writeFileSync(`${ruta}.tmp`, `${JSON.stringify(estado, null, 2)}\n`, { flush: true });
  renameSync(`${ruta}.tmp`, ruta);
}
