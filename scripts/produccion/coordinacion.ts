/**
 * Coordinación entre el servicio y la actualización o los comandos manuales (que corre el
 * usuario), con cuentas distintas. No hay canal que escuche órdenes: cada uno escribe archivos en
 * una carpeta donde solo él puede escribir, así que quién puede pedir qué lo deciden los permisos
 * del sistema.
 *
 *   data/servicio.json               lo escribe el servicio: latido, procesos, pausa atendida y
 *                                    restauración hecha
 *   operacion/actualizador/senal.json  lo escribe la actualización: latido, pausa y restauración
 *                                    pedidas
 *   operacion/control/               lo escribe el usuario: detenido y pedidos de restauración
 *                                    (ver restauracion.ts)
 *
 * Lo que escribe el servicio es dato no confiable para el resto: se valida campo por campo. Por
 * eso la actualización nunca borra ni escribe en `data/`: un enlace plantado ahí llevaría esa
 * escritura a otro archivo. La base la restaura el propio servicio, con sus permisos.
 */
import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { RecuperacionFallida } from './estado.ts';
import type { Supervisor } from './supervisor.ts';

/** Un latido más viejo que esto significa que el proceso ya no está. */
export const VIGENCIA_SERVICIO_MS = 15_000;
/** Más holgado: la actualización ejecuta comandos de Git que la bloquean mientras corren. */
export const VIGENCIA_ACTUALIZACION_MS = 60_000;

export interface EstadoServicio {
  /** `detenido`: no queda ningún proceso de los servicios. */
  estado: 'corriendo' | 'detenido';
  detenidoPorUsuario: boolean;
  servicios: { nombre: string; pid: number | null; reinicios: number }[];
}

/** Restauración de la base atendida por el servicio; `error` es texto del servicio, ya saneado. */
export interface Restauracion {
  id: string;
  error: string | null;
}

export interface InformeServicio extends EstadoServicio {
  latido: number;
  /** Pausa pedida por la actualización que ya está cumplida (no queda ningún proceso). */
  pausa: string | null;
  restauracion: Restauracion | null;
  /**
   * La recuperación de una actualización cortada falla una y otra vez y el servicio sigue
   * esperándola: la plataforma queda caída hasta que alguien intervenga.
   */
  bloqueo: RecuperacionFallida | null;
}

/** Pedido de restaurar la base: `respaldo` es el nombre de la carpeta del respaldo, o `null`. */
export interface PedidoRestauracion {
  id: string;
  respaldo: string | null;
}

export interface Senal {
  latido: number;
  pausa: string | null;
  restaurar: PedidoRestauracion | null;
}

/** Cada cuánto se vuelven a buscar procesos sueltos mientras el servicio está detenido. */
export const BARRIDO_MS = 10_000;
/** Un barrido más largo que esto se anota en el log: demora la confirmación de la pausa. */
export const BARRIDO_LENTO_MS = 10_000;

export function vigente(latido: number, vigenciaMs: number, ahora = Date.now()): boolean {
  return Math.abs(ahora - latido) < vigenciaMs;
}

/**
 * Escribe y renombra, para que nadie lea un archivo a medias. En Windows el renombrado falla si
 * otro proceso lo está leyendo: se reintenta y, si no hay caso, se devuelve `false`.
 */
export function escribirJson(ruta: string, valor: unknown): boolean {
  const temporal = `${ruta}.${process.pid}.tmp`;
  try {
    mkdirSync(dirname(ruta), { recursive: true });
    // `flush`: sin él, un apagón puede dejar el archivo renombrado y lleno de ceros.
    writeFileSync(temporal, `${JSON.stringify(valor)}\n`, { flush: true });
    for (let intento = 0; ; intento++) {
      try {
        renameSync(temporal, ruta);
        return true;
      } catch (error) {
        if (intento >= 20) throw error;
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10);
      }
    }
  } catch (error) {
    console.error(`No se pudo escribir ${ruta}: ${(error as Error).message}`);
    try {
      rmSync(temporal, { force: true });
    } catch {
      // Queda un temporal suelto; no molesta.
    }
    return false;
  }
}

type Objeto = Record<string, unknown>;
const esObjeto = (valor: unknown): valor is Objeto => typeof valor === 'object' && valor !== null;
const esId = (valor: unknown): valor is string =>
  typeof valor === 'string' && /^[\w-]{1,64}$/.test(valor);
const esEntero = (valor: unknown): valor is number => Number.isSafeInteger(valor);
/** Nombre de una carpeta de respaldo: sin separadores ni puntos, no sale de `respaldos/`. */
export const esNombreRespaldo = (valor: unknown): valor is string =>
  typeof valor === 'string' && /^[\w-]{1,100}$/.test(valor);

/** Texto del servicio que va a un log: sin caracteres de control y acotado. */
const saneado = (texto: string) =>
  texto.replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ').slice(0, 300);

function restauracionValida(valor: unknown): Restauracion | null {
  if (!esObjeto(valor) || !esId(valor['id'])) return null;
  const { error } = valor;
  return { id: valor['id'], error: typeof error === 'string' ? saneado(error) : null };
}

function pedidoValido(valor: unknown): PedidoRestauracion | null {
  if (!esObjeto(valor) || !esId(valor['id'])) return null;
  const { respaldo } = valor;
  if (respaldo !== null && !esNombreRespaldo(respaldo)) return null;
  return { id: valor['id'], respaldo };
}

export function leerJson(ruta: string): unknown {
  return JSON.parse(readFileSync(ruta, 'utf8')) as unknown;
}

function bloqueoValido(valor: unknown): RecuperacionFallida | null {
  if (!esObjeto(valor) || !esEntero(valor['fallos']) || typeof valor['error'] !== 'string') {
    return null;
  }
  return { fallos: valor['fallos'], error: valor['error'] };
}

function informeValido(valor: unknown): InformeServicio | null {
  if (!esObjeto(valor) || !esEntero(valor['latido']) || !Array.isArray(valor['servicios'])) {
    return null;
  }
  const { estado, pausa } = valor;
  if (estado !== 'corriendo' && estado !== 'detenido') return null;
  const servicios: EstadoServicio['servicios'] = [];
  for (const servicio of valor['servicios'] as unknown[]) {
    if (!esObjeto(servicio)) return null;
    const { nombre, pid, reinicios } = servicio;
    if (!esId(nombre) || !esEntero(reinicios) || (pid !== null && !esEntero(pid))) return null;
    servicios.push({ nombre, pid, reinicios });
  }
  return {
    latido: valor['latido'],
    estado,
    detenidoPorUsuario: valor['detenidoPorUsuario'] === true,
    pausa: esId(pausa) ? pausa : null,
    restauracion: restauracionValida(valor['restauracion']),
    bloqueo: bloqueoValido(valor['bloqueo']),
    servicios,
  };
}

export type ConsultaServicio =
  | { informe: InformeServicio; motivo: null }
  /** `motivo` dice por qué no se puede contar con el servicio. */
  | { informe: null; motivo: string };

/** Lo que informa el servicio, distinguiendo «no está» de «no puedo saberlo». */
export function consultarServicio(ruta: string, ahora = Date.now()): ConsultaServicio {
  let valor: unknown;
  try {
    valor = leerJson(ruta);
  } catch (error) {
    const { code, message } = error as NodeJS.ErrnoException;
    if (code === 'ENOENT') return { informe: null, motivo: 'el servicio nunca informó su estado' };
    if (code === 'EACCES' || code === 'EPERM') {
      return { informe: null, motivo: `sin permiso para leer ${ruta}` };
    }
    return { informe: null, motivo: `no se pudo leer ${ruta}: ${message}` };
  }
  const informe = informeValido(valor);
  if (!informe) return { informe: null, motivo: `${ruta} no tiene el formato esperado` };
  if (!vigente(informe.latido, VIGENCIA_SERVICIO_MS, ahora)) {
    const desde = informe.latido > 0 ? ` desde ${new Date(informe.latido).toISOString()}` : '';
    return { informe: null, motivo: `el servicio no informa su estado${desde}` };
  }
  return { informe, motivo: null };
}

/** Señal de la actualización en marcha, o `null` si no hay ninguna. */
export function leerSenal(ruta: string, ahora = Date.now()): Senal | null {
  let valor: unknown;
  try {
    valor = leerJson(ruta);
  } catch {
    return null;
  }
  if (!esObjeto(valor) || !esEntero(valor['latido'])) return null;
  if (!vigente(valor['latido'], VIGENCIA_ACTUALIZACION_MS, ahora)) return null;
  return {
    latido: valor['latido'],
    pausa: esId(valor['pausa']) ? valor['pausa'] : null,
    restaurar: pedidoValido(valor['restaurar']),
  };
}

export interface Pausa {
  liberar(): void;
}

/** Lado de la actualización: late mientras corre y pide pausas. */
export class Emisor {
  readonly #ruta: string;
  #pausa: string | null = null;
  #restaurar: PedidoRestauracion | null = null;
  #reloj: NodeJS.Timeout | null = null;

  constructor(ruta: string) {
    this.#ruta = ruta;
  }

  abrir(latidoMs = 1000): void {
    this.#emitir();
    this.#reloj = setInterval(() => this.#emitir(), latidoMs);
  }

  pausar(): Pausa & { id: string } {
    const id = randomUUID();
    this.#pausa = id;
    this.#emitir();
    return {
      id,
      liberar: () => {
        if (this.#pausa !== id) return;
        this.#pausa = null;
        this.#emitir();
      },
    };
  }

  /** Pide al servicio que restaure la base desde el respaldo `respaldo` (nombre), o la quite. */
  restaurar(respaldo: string | null): { id: string; terminar(): void } {
    if (respaldo !== null && !esNombreRespaldo(respaldo)) {
      throw new Error(`Nombre de respaldo inválido: «${respaldo}».`);
    }
    const id = randomUUID();
    this.#restaurar = { id, respaldo };
    this.#emitir();
    return {
      id,
      terminar: () => {
        if (this.#restaurar?.id !== id) return;
        this.#restaurar = null;
        this.#emitir();
      },
    };
  }

  cerrar(): void {
    if (this.#reloj) clearInterval(this.#reloj);
    this.#reloj = null;
    rmSync(this.#ruta, { force: true });
  }

  #emitir(): void {
    const senal: Senal = { latido: Date.now(), pausa: this.#pausa, restaurar: this.#restaurar };
    escribirJson(this.#ruta, senal);
  }
}

export interface OpcionesCoordinador {
  /** Restaura la base desde la carpeta de respaldo `respaldo` (nombre), o la quita con `null`. */
  restaurar?(respaldo: string | null): void;
  /**
   * Termina los procesos de la cuenta que no son de este supervisor (por ejemplo, uno que dejó un
   * servicio comprometido). Devuelve cuántos terminó y cuántos no pudo.
   */
  barrer?(): Promise<{ terminados: number; fallidos: number }>;
  /** Algo del servicio todavía usa la base (una copia en marcha): la pausa espera. */
  ocupado?(): boolean;
  /** Por qué la recuperación de la actualización a medias no avanza; `null` si no hay motivo. */
  bloqueo?(): RecuperacionFallida | null;
}

/**
 * Lado del servicio: detiene los procesos mientras la actualización lo pida, y también si una
 * actualización quedó a medias y nadie la deshizo (la versión nueva no debe tocar la base).
 * Con los procesos detenidos, busca procesos sueltos de la cuenta y atiende la restauración.
 */
export class Coordinador {
  readonly #supervisor: Supervisor;
  readonly #avisar: (mensaje: string) => void;
  readonly #opciones: OpcionesCoordinador;
  #retenido: 'pausa' | 'a-medias' | null = null;
  #bloqueado = false;
  #barriendo = false;
  /** Fin del último barrido desde que está detenido; `null` si todavía no hubo. */
  #barridoEn: number | null = null;
  #restauracion: Restauracion | null = null;

  constructor(
    supervisor: Supervisor,
    avisar: (mensaje: string) => void,
    opciones: OpcionesCoordinador = {},
  ) {
    this.#supervisor = supervisor;
    this.#avisar = avisar;
    this.#opciones = opciones;
  }

  /** Un ciclo. Devuelve lo que hay que informar. */
  revisar(senal: Senal | null, aMedias: boolean, ahora = Date.now()): InformeServicio {
    const retener = senal?.pausa ? 'pausa' : !senal && aMedias ? 'a-medias' : null;
    if (retener !== this.#retenido) {
      const antes = this.#retenido;
      this.#retenido = retener;
      if (retener) {
        this.#avisar(
          retener === 'pausa'
            ? 'Pausa pedida: se detienen los servicios.'
            : 'Hay una actualización sin terminar: corre «npm run actualizar» para que la deshaga.',
        );
        if (!antes) void this.#supervisor.pausar();
      } else {
        this.#avisar('Terminó la pausa.');
        this.#supervisor.reanudar();
      }
    } else {
      this.#supervisor.revisar();
    }
    const estado = this.#supervisor.estado();
    const quieto = this.#quieto(estado, ahora) && !this.#opciones.ocupado?.();
    if (quieto) this.#atenderRestauracion(senal?.restaurar ?? null);
    return {
      latido: ahora,
      ...estado,
      pausa: quieto ? (senal?.pausa ?? null) : null,
      restauracion: this.#restauracion,
      bloqueo: this.#revisarBloqueo(retener === 'a-medias'),
    };
  }

  /** Avisa una sola vez en el log cuando la recuperación queda bloqueada. */
  #revisarBloqueo(aMedias: boolean): RecuperacionFallida | null {
    const bloqueo = aMedias ? (this.#opciones.bloqueo?.() ?? null) : null;
    if (bloqueo && !this.#bloqueado) {
      this.#avisar(
        `ATENCIÓN: la plataforma sigue detenida. La recuperación de la actualización falló ${bloqueo.fallos} veces: ${bloqueo.error}. ` +
          'Revisa «npm run servicio:estado» y el log de la actualización, y vuelve a correr «npm run actualizar».',
      );
    }
    this.#bloqueado = bloqueo !== null;
    return bloqueo;
  }

  /**
   * Sin procesos del supervisor y, si hay barrido, con uno terminado desde que se detuvo. Un
   * barrido que no logra terminar algo no bloquea: se avisa en el log.
   */
  #quieto(estado: EstadoServicio, ahora: number): boolean {
    const sinProcesos = estado.servicios.every((servicio) => servicio.pid === null);
    const detenido = this.#retenido !== null || estado.detenidoPorUsuario;
    const { barrer } = this.#opciones;
    if (!sinProcesos || !detenido) {
      this.#barridoEn = null;
      return sinProcesos;
    }
    if (!barrer) return true;
    if (!this.#barriendo && (this.#barridoEn === null || ahora - this.#barridoEn >= BARRIDO_MS)) {
      this.#barriendo = true;
      const inicio = Date.now();
      barrer()
        .then(({ terminados, fallidos }) => {
          if (terminados > 0) {
            this.#avisar(
              `ATENCIÓN: se terminaron ${terminados} procesos de la cuenta que no eran del ` +
                'servicio. Puede ser un servicio comprometido: revisa los logs.',
            );
          }
          if (fallidos > 0) this.#avisar(`No se pudieron terminar ${fallidos} procesos sueltos.`);
        })
        .catch((error: unknown) => {
          this.#avisar(`No se pudo buscar procesos sueltos: ${(error as Error).message}`);
        })
        .finally(() => {
          this.#barriendo = false;
          this.#barridoEn = Date.now();
          const duracion = this.#barridoEn - inicio;
          if (duracion > BARRIDO_LENTO_MS) {
            this.#avisar(`El barrido de procesos sueltos tardó ${Math.round(duracion / 1000)} s.`);
          }
        });
    }
    return this.#barridoEn !== null;
  }

  #atenderRestauracion(pedido: PedidoRestauracion | null): void {
    const { restaurar } = this.#opciones;
    if (!pedido || !restaurar || pedido.id === this.#restauracion?.id) return;
    let error: string | null = null;
    try {
      restaurar(pedido.respaldo);
      this.#avisar(
        pedido.respaldo
          ? `Base restaurada desde el respaldo ${pedido.respaldo}.`
          : 'Base quitada: no había antes de la actualización.',
      );
    } catch (fallo) {
      error = fallo instanceof Error ? fallo.message : String(fallo);
      this.#avisar(`No se pudo restaurar la base: ${error}`);
    }
    this.#restauracion = { id: pedido.id, error };
  }
}
