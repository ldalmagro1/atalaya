import type { Socket } from 'node:net';
import type { EstadoServicio } from './canal.ts';
import type { Servicio } from './servicios.ts';

export interface Proceso {
  pid: number | undefined;
  /** Se cumple cuando el proceso terminó, por cualquier motivo, con una descripción. */
  fin: Promise<string>;
  terminar(): void;
}

export interface OpcionesSupervisor {
  servicios: Servicio[];
  lanzar(servicio: Servicio): Proceso;
  detenidoPorUsuario(): boolean;
  avisar(mensaje: string): void;
  /** Se llama al terminar una pausa; si devuelve `true`, no se relanza nada (el proceso sale). */
  recargar?(): boolean;
  esperaInicialMs?: number;
  esperaMaximaMs?: number;
  /** Un proceso que vivió al menos esto vuelve a empezar con la espera inicial. */
  estableMs?: number;
}

interface Hijo {
  servicio: Servicio;
  proceso: Proceso | null;
  reloj: NodeJS.Timeout | null;
  fallos: number;
  reinicios: number;
}

/** Mantiene los servicios corriendo y los relanza con espera creciente si se caen. */
export class Supervisor {
  readonly #opciones: OpcionesSupervisor;
  readonly #hijos: Hijo[];
  #pausas = 0;
  #apagado = false;

  constructor(opciones: OpcionesSupervisor) {
    this.#opciones = opciones;
    this.#hijos = opciones.servicios.map((servicio) => ({
      servicio,
      proceso: null,
      reloj: null,
      fallos: 0,
      reinicios: 0,
    }));
  }

  /** Lleva los procesos al estado que corresponde. Es idempotente. */
  revisar(): void {
    if (this.#debeCorrer()) {
      for (const hijo of this.#hijos) if (!hijo.proceso && !hijo.reloj) this.#lanzar(hijo);
    } else {
      for (const hijo of this.#hijos) this.#parar(hijo);
    }
  }

  estado(): EstadoServicio {
    const vivos = this.#hijos.some((hijo) => hijo.proceso);
    return {
      estado: vivos || this.#debeCorrer() ? 'corriendo' : 'detenido',
      detenidoPorUsuario: this.#opciones.detenidoPorUsuario(),
      servicios: this.#hijos.map((hijo) => ({
        nombre: hijo.servicio.nombre,
        pid: hijo.proceso?.pid ?? null,
        reinicios: hijo.reinicios,
      })),
    };
  }

  /** Detiene todo y se cumple cuando no queda ningún proceso. */
  async pausar(): Promise<void> {
    this.#pausas++;
    const fines = this.#hijos.flatMap((hijo) => (hijo.proceso ? [hijo.proceso.fin] : []));
    this.revisar();
    await Promise.all(fines);
  }

  reanudar(): void {
    this.#pausas = Math.max(0, this.#pausas - 1);
    if (this.#pausas === 0 && this.#opciones.recargar?.()) return;
    this.revisar();
  }

  cantidadDePausas(): number {
    return this.#pausas;
  }

  async apagar(): Promise<void> {
    this.#apagado = true;
    await this.pausar();
  }

  /** Atiende una conexión del canal: `estado`, o `pausar` mientras siga abierta. */
  atender(socket: Socket): void {
    let pausa = false;
    socket.once('data', (dato) => {
      const pedido = dato.toString('utf8').trim();
      if (pedido === 'estado') {
        socket.end(`${JSON.stringify(this.estado())}\n`);
      } else if (pedido === 'pausar') {
        pausa = true;
        this.#opciones.avisar('Pausa pedida: se detienen los servicios.');
        void this.pausar().then(() => socket.write('pausado\n'));
      } else {
        socket.destroy();
      }
    });
    socket.once('close', () => {
      if (!pausa || this.#apagado) return;
      this.#opciones.avisar('Terminó la pausa.');
      this.reanudar();
    });
  }

  #debeCorrer(): boolean {
    return !this.#apagado && this.#pausas === 0 && !this.#opciones.detenidoPorUsuario();
  }

  #lanzar(hijo: Hijo): void {
    const { esperaInicialMs = 1000, esperaMaximaMs = 60_000, estableMs = 60_000 } = this.#opciones;
    const inicio = Date.now();
    const proceso = this.#opciones.lanzar(hijo.servicio);
    hijo.proceso = proceso;
    this.#opciones.avisar(`${hijo.servicio.nombre}: arrancó (pid ${proceso.pid ?? '?'}).`);

    void proceso.fin.then((motivo) => {
      // Si ya no es el proceso actual, lo detuvo el supervisor.
      if (hijo.proceso !== proceso) return;
      hijo.proceso = null;
      if (!this.#debeCorrer()) return;
      if (Date.now() - inicio >= estableMs) hijo.fallos = 0;
      const espera = Math.min(esperaInicialMs * 2 ** hijo.fallos, esperaMaximaMs);
      hijo.fallos++;
      hijo.reinicios++;
      this.#opciones.avisar(
        `${hijo.servicio.nombre}: se cayó (${motivo}); se relanza en ${espera} ms.`,
      );
      hijo.reloj = setTimeout(() => {
        hijo.reloj = null;
        this.revisar();
      }, espera);
    });
  }

  #parar(hijo: Hijo): void {
    if (hijo.reloj) {
      clearTimeout(hijo.reloj);
      hijo.reloj = null;
    }
    hijo.fallos = 0;
    const proceso = hijo.proceso;
    if (!proceso) return;
    proceso.terminar();
    void proceso.fin.then(() => {
      if (hijo.proceso !== proceso) return;
      hijo.proceso = null;
      this.#opciones.avisar(`${hijo.servicio.nombre}: detenido.`);
      // Si la pausa terminó mientras el proceso salía, hay que relanzarlo.
      this.revisar();
    });
  }
}
