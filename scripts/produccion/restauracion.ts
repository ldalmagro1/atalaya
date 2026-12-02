/**
 * Restauración de la base desde una copia.
 *
 * En la instalación la hace el servicio, dueño de la base: el usuario solo deja un pedido con el
 * nombre de una copia en `operacion/control/`, y el servicio anota cómo va en
 * `data/restauracion.json`. En una carpeta nueva la hace el propio comando.
 */
import { constants, copyFileSync, existsSync, mkdirSync, renameSync, rmSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { exigirArchivoPropio } from './base.ts';
import { escribirJson, leerJson, vigente } from './coordinacion.ts';
import { crearCopia, leerNombre, validarCopia } from './respaldo.ts';

/** Un pedido más viejo no se atiende: restaurar mucho después de pedirlo perdería datos. */
export const VIGENCIA_PEDIDO_MS = 2 * 60_000;
/** Donde quedan, sin validar, los archivos de una base que no se pudo copiar. Solo la última. */
export const CARPETA_DESCARTADA = 'base-descartada';
const SUFIJOS = ['', '-wal', '-shm'];

export interface PedidoDeCopia {
  id: string;
  /** Nombre de una copia de la carpeta de respaldos. */
  copia: string;
  momento: number;
}

export type EstadoRestauracion =
  | 'en-curso'
  | 'hecha'
  /** La plataforma no respondió bien y se volvió a la base anterior. */
  | 'revertida'
  /** No se tocó la base. */
  | 'rechazada'
  | 'error';

export interface ResultadoRestauracion {
  id: string;
  estado: EstadoRestauracion;
  detalle: string;
}

const ESTADOS: EstadoRestauracion[] = ['en-curso', 'hecha', 'revertida', 'rechazada', 'error'];
const esId = (valor: unknown): valor is string =>
  typeof valor === 'string' && /^[\w-]{1,64}$/.test(valor);

function leerObjeto(ruta: string): Record<string, unknown> | null {
  try {
    const valor = leerJson(ruta);
    return typeof valor === 'object' && valor !== null ? (valor as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export function leerPedidoDeCopia(ruta: string, ahora = Date.now()): PedidoDeCopia | null {
  const valor = leerObjeto(ruta);
  if (!valor) return null;
  const { id, copia, momento } = valor;
  if (!esId(id) || typeof copia !== 'string' || !leerNombre(copia)) return null;
  if (typeof momento !== 'number' || !vigente(momento, VIGENCIA_PEDIDO_MS, ahora)) return null;
  return { id, copia, momento };
}

/** Lo escribe el servicio: se valida y el texto se acota antes de mostrarlo. */
export function leerResultado(ruta: string): ResultadoRestauracion | null {
  const valor = leerObjeto(ruta);
  if (!valor) return null;
  const { id, estado, detalle } = valor;
  if (!esId(id) || !ESTADOS.includes(estado as EstadoRestauracion)) return null;
  const texto = typeof detalle === 'string' ? detalle : '';
  return {
    id,
    estado: estado as EstadoRestauracion,
    detalle: texto.replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ').slice(0, 500),
  };
}

/** Deja la copia como `atalaya.db` en una carpeta sin base. Nunca pisa nada. */
export function restaurarEnCarpeta(copia: string, carpeta: string): string {
  validarCopia(copia);
  const destino = join(resolve(carpeta), 'atalaya.db');
  const ocupado = SUFIJOS.map((sufijo) => destino + sufijo).find((ruta) => existsSync(ruta));
  if (ocupado) throw new Error(`Ya existe ${ocupado}: elige una carpeta sin base.`);
  mkdirSync(dirname(destino), { recursive: true });
  copyFileSync(copia, destino, constants.COPYFILE_EXCL);
  return destino;
}

/**
 * Reemplaza la base con los servicios detenidos. La copia se prepara al lado y entra de un solo
 * renombrado; el journal de la base anterior se quita antes, porque SQLite lo aplicaría encima.
 */
export function reemplazarBase(base: string, copia: string): void {
  validarCopia(copia);
  exigirArchivoPropio(base);
  const preparada = `${base}.restaurando`;
  rmSync(preparada, { force: true });
  copyFileSync(copia, preparada, constants.COPYFILE_EXCL);
  for (const sufijo of ['-wal', '-shm']) rmSync(base + sufijo, { force: true });
  renameSync(preparada, base);
}

function moverBase(desde: string, hasta: string): void {
  for (const sufijo of SUFIJOS) {
    rmSync(hasta + sufijo, { force: true });
    if (existsSync(desde + sufijo)) renameSync(desde + sufijo, hasta + sufijo);
  }
}

export interface OpcionesRestaurador {
  base: string;
  carpeta: string;
  /** `data/restauracion.json`. */
  resultado: string;
  avisar(mensaje: string): void;
  pausar(): Promise<void>;
  reanudar(): void;
  detenidoPorUsuario(): boolean;
  /** Espera a que la plataforma responda bien. Devuelve el problema, o `null` si está sana. */
  comprobarSalud(): Promise<string | null>;
  /** Se cumple cuando no queda una copia periódica leyendo la base. */
  esperarCopia(): Promise<void>;
}

/** Lado del servicio: atiende un pedido a la vez y cada pedido una sola vez. */
export class Restaurador {
  readonly #opciones: OpcionesRestaurador;
  #atendido: string | null;
  #enCurso: Promise<void> | null = null;

  constructor(opciones: OpcionesRestaurador) {
    this.#opciones = opciones;
    const previo = leerResultado(opciones.resultado);
    this.#atendido = previo?.id ?? null;
    if (previo?.estado === 'en-curso') {
      this.#anotar(
        previo.id,
        'error',
        'La restauración se cortó a medias. Revisa la web y, si hace falta, restaura de nuevo: ' +
          'la base anterior quedó en la carpeta de respaldos.',
      );
    }
  }

  get ocupado(): boolean {
    return this.#enCurso !== null;
  }

  async terminar(): Promise<void> {
    await this.#enCurso;
  }

  /** `bloqueado`: hay una actualización en marcha o a medias. */
  revisar(pedido: PedidoDeCopia | null, bloqueado: boolean): void {
    if (!pedido || this.#enCurso || pedido.id === this.#atendido) return;
    this.#atendido = pedido.id;
    if (bloqueado) {
      this.#anotar(pedido.id, 'rechazada', 'Hay una actualización en marcha o sin terminar.');
      return;
    }
    this.#enCurso = this.#restaurar(pedido)
      .catch((error: unknown) => this.#anotar(pedido.id, 'error', (error as Error).message))
      .finally(() => (this.#enCurso = null));
  }

  #anotar(id: string, estado: EstadoRestauracion, detalle: string): void {
    escribirJson(this.#opciones.resultado, { id, estado, detalle });
    this.#opciones.avisar(`Restauración (${estado}): ${detalle}`);
  }

  async #restaurar({ id, copia }: PedidoDeCopia): Promise<void> {
    const { base, carpeta } = this.#opciones;
    const origen = join(carpeta, basename(copia));
    try {
      validarCopia(origen);
    } catch (error) {
      this.#anotar(id, 'rechazada', (error as Error).message);
      return;
    }
    this.#anotar(id, 'en-curso', `se restaura ${copia}.`);

    let deshacer: () => void;
    await this.#opciones.pausar();
    try {
      await this.#opciones.esperarCopia();
      deshacer = await this.#guardarActual();
      try {
        reemplazarBase(base, origen);
      } catch (error) {
        deshacer();
        throw error;
      }
    } finally {
      this.#opciones.reanudar();
    }

    if (this.#opciones.detenidoPorUsuario()) {
      this.#anotar(id, 'hecha', 'El servicio está detenido: no se comprobó el arranque.');
      return;
    }
    const problema = await this.#opciones.comprobarSalud();
    if (!problema) {
      this.#anotar(id, 'hecha', `La plataforma responde bien con ${copia}.`);
      return;
    }
    await this.#opciones.pausar();
    try {
      deshacer();
    } finally {
      this.#opciones.reanudar();
    }
    this.#anotar(id, 'revertida', `Con la copia no respondió bien (${problema}).`);
  }

  /** Guarda la base actual y devuelve cómo volver a ella. */
  async #guardarActual(): Promise<() => void> {
    const { base, carpeta, avisar } = this.#opciones;
    try {
      const nombre = await crearCopia(base, carpeta, { previa: true });
      if (nombre === null) {
        return () => {
          for (const sufijo of SUFIJOS) rmSync(base + sufijo, { force: true });
        };
      }
      avisar(`La base actual quedó en ${nombre}.`);
      return () => reemplazarBase(base, join(carpeta, nombre));
    } catch (error) {
      // Una base dañada no pasa la validación, y es justo cuando más hace falta restaurar.
      const aparte = join(dirname(base), CARPETA_DESCARTADA);
      mkdirSync(aparte, { recursive: true });
      const descartada = join(aparte, basename(base));
      moverBase(base, descartada);
      avisar(
        `No se pudo copiar la base actual (${(error as Error).message}): sus archivos quedaron ` +
          `en ${aparte}.`,
      );
      return () => moverBase(descartada, base);
    }
  }
}
