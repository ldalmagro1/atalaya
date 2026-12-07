/**
 * La tarea de actualización corre cada minuto con su propia cuenta y decide aquí si hay algo que
 * hacer. Así el usuario pide una actualización sin ejecutar nada con permisos sobre el código.
 */
import { leerJson } from './coordinacion.ts';
import type { Estado } from './estado.ts';
import type { Resultado } from './actualizador.ts';

export interface Agenda {
  /** Última vez que la tarea revisó si había algo que hacer. */
  revision?: number;
  /** Última corrida programada (se anota antes de correrla). */
  automatica?: number;
  /** Último intento de deshacer una actualización a medias. */
  recuperacion?: number;
  /** Último pedido manual atendido; sin `resultado`, todavía en marcha o cortado. */
  pedido?: { id: string; resultado?: Resultado };
}

export type Corrida = 'recuperar' | 'manual' | 'auto';

/** Una recuperación que falla (por ejemplo, sin red) no se reintenta cada minuto. */
export const REINTENTO_RECUPERACION_MS = 10 * 60_000;

/**
 * Una agenda dañada (un apagón puede dejarla llena de ceros) cuenta como vacía: la tarea la vuelve
 * a escribir en su siguiente revisión. Los demás errores, como la falta de permisos, se propagan.
 */
export function leerAgenda(ruta: string, avisar?: (mensaje: string) => void): Agenda {
  try {
    const valor = leerJson(ruta);
    if (typeof valor === 'object' && valor !== null) return valor as Agenda;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return {};
    if (!(error instanceof SyntaxError)) throw error;
  }
  avisar?.(`La agenda ${ruta} está dañada: se empieza de nuevo.`);
  return {};
}

/** Identificador del pedido manual, o `null`. Un pedido no dice qué instalar: solo «ahora». */
export function leerPedido(ruta: string): string | null {
  try {
    const { id } = leerJson(ruta) as { id?: unknown };
    return typeof id === 'string' && /^[\w-]{1,64}$/.test(id) ? id : null;
  } catch {
    return null;
  }
}

/** El momento programado más reciente, en hora local. */
export function ultimoHorario(hora: string, ahora: number): number {
  const partes = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(hora);
  if (!partes) throw new Error(`Hora inválida: «${hora}» (se espera HH:MM).`);
  const momento = new Date(ahora);
  momento.setHours(Number(partes[1]), Number(partes[2]), 0, 0);
  if (momento.getTime() > ahora) momento.setDate(momento.getDate() - 1);
  return momento.getTime();
}

export function decidir(entrada: {
  estado: Estado;
  agenda: Agenda;
  pedido: string | null;
  hora: string;
  ahora: number;
}): Corrida | null {
  const { estado, agenda, pedido, hora, ahora } = entrada;
  if (pedido !== null && pedido !== agenda.pedido?.id) return 'manual';
  if (estado.enCurso) {
    const ultimo = agenda.recuperacion;
    return ultimo === undefined || ahora - ultimo >= REINTENTO_RECUPERACION_MS ? 'recuperar' : null;
  }
  // Si el equipo estaba apagado a la hora programada, corre apenas esté disponible.
  return (agenda.automatica ?? 0) < ultimoHorario(hora, ahora) ? 'auto' : null;
}
