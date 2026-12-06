import type { Pausa } from './coordinacion.ts';
import { conFalloDeRecuperacion, type EnCurso, type Estado } from './estado.ts';

/** Todo lo que toca el sistema; los tests lo reemplazan. */
export interface Sistema {
  rama(): string;
  hayCambiosLocales(): boolean;
  traer(rama: string): void;
  commit(ref: string): string;
  esAncestro(ancestro: string, descendiente: string): boolean;
  /** Avanza la rama actual, solo con avance directo. */
  avanzar(commit: string): void;
  /** Vuelve la rama actual a un commit anterior sin pisar cambios locales. */
  volver(commit: string): void;
  instalarYCompilar(): Promise<void>;
  respaldarBase(commit: string): string | null;
  /** Con las cuentas separadas, la restaura el servicio a pedido (ver `pedirRestauracion`). */
  restaurarBase(respaldo: string | null): Promise<void>;
  /**
   * Detiene los servicios. `null` si no hay un servicio al que arrancar después (no está corriendo
   * o el usuario lo detuvo): en ese caso no se puede comprobar el arranque.
   * Lanza si hay procesos de Atalaya corriendo fuera del servicio.
   */
  pausar(): Promise<Pausa | null>;
  /** Espera a que la plataforma responda bien. Devuelve el problema, o `null` si está sana. */
  comprobarSalud(): Promise<string | null>;
}

export interface Opciones {
  sistema: Sistema;
  leer(): Estado;
  guardar(estado: Estado): void;
  avisar(mensaje: string): void;
  /** Rama de la instalación; distinta de `main` solo para probar. */
  rama?: string;
  /** Corrida programada: no reintenta un commit que ya falló. */
  automatica?: boolean;
}

export type Resultado =
  /** No había nada nuevo: no se tocó el servicio. */
  | 'sin-cambios'
  | 'actualizada'
  /** Se dejó todo como estaba por el estado del clon o porque el commit ya había fallado. */
  | 'omitida'
  /** Falló y quedó la versión anterior. */
  | 'revertida'
  | 'error';

const corto = (commit: string) => commit.slice(0, 7);
const motivo = (error: unknown) => (error instanceof Error ? error.message : String(error));

/**
 * Vuelve a la versión anterior y, si la nueva llegó a arrancar, restaura la base. `retenida` es la
 * pausa que todavía está tomada: con dos a la vez, soltar una no volvería a arrancar el servicio.
 */
async function revertir(
  opciones: Opciones,
  enCurso: EnCurso,
  retenida: Pausa | null = null,
): Promise<void> {
  const { sistema, avisar } = opciones;
  avisar(`Se vuelve a la versión ${corto(enCurso.anterior)}.`);
  const pausa = retenida ?? (await sistema.pausar());
  try {
    sistema.volver(enCurso.anterior);
    await sistema.instalarYCompilar();
    if (enCurso.arrancado && enCurso.respaldo !== undefined) {
      await sistema.restaurarBase(enCurso.respaldo);
      avisar('Base restaurada desde el respaldo.');
    }
  } finally {
    pausa?.liberar();
  }
  if (!pausa) return;
  const problema = await sistema.comprobarSalud();
  avisar(
    problema
      ? `La versión anterior quedó instalada pero no responde bien: ${problema}`
      : 'La versión anterior responde bien.',
  );
}

/** Deshace una actualización que se cortó a medias (por ejemplo, por un corte de luz). */
export async function recuperar(opciones: Opciones): Promise<Resultado> {
  const estado = opciones.leer();
  if (!estado.enCurso) return 'sin-cambios';
  opciones.avisar(`La actualización a ${corto(estado.enCurso.nuevo)} quedó sin terminar.`);
  try {
    await revertir(opciones, estado.enCurso);
  } catch (error) {
    opciones.avisar(`No se pudo volver atrás: ${motivo(error)}`);
    opciones.guardar(conFalloDeRecuperacion(estado, motivo(error)));
    return 'error';
  }
  opciones.guardar({ instalado: estado.enCurso.anterior, fallido: estado.fallido });
  return 'revertida';
}

export async function actualizar(opciones: Opciones): Promise<Resultado> {
  const { sistema, avisar, rama = 'main', automatica = false } = opciones;

  if (opciones.leer().enCurso && (await recuperar(opciones)) === 'error') return 'error';
  const estado = opciones.leer();

  let actual: string;
  let nuevo: string;
  try {
    const enRama = sistema.rama();
    if (enRama !== rama) {
      avisar(`Sin actualizar: el clon está en «${enRama}» y no en «${rama}».`);
      return 'omitida';
    }
    if (sistema.hayCambiosLocales()) {
      avisar('Sin actualizar: el clon tiene cambios locales.');
      return 'omitida';
    }
    sistema.traer(rama);
    actual = sistema.commit('HEAD');
    nuevo = sistema.commit(`origin/${rama}`);
    if (!sistema.esAncestro(actual, nuevo)) {
      avisar(`Sin actualizar: el clon tiene commits que no están en origin/${rama}.`);
      return 'omitida';
    }
  } catch (error) {
    avisar(`No se pudo consultar el repositorio: ${motivo(error)}`);
    return 'error';
  }

  // Se compara con lo instalado y no con HEAD: así también se aplica un `git pull` hecho a mano.
  if (estado.instalado === nuevo && actual === nuevo) {
    avisar(`Sin cambios (${corto(nuevo)}).`);
    return 'sin-cambios';
  }
  if (automatica && estado.fallido === nuevo) {
    avisar(`Sin actualizar: ${corto(nuevo)} ya falló. Para reintentarlo, «npm run actualizar».`);
    return 'omitida';
  }

  const enCurso: EnCurso = { anterior: estado.instalado ?? actual, nuevo, arrancado: false };
  avisar(`Actualizando de ${corto(enCurso.anterior)} a ${corto(nuevo)}.`);

  let pausa: Pausa | null = null;
  try {
    pausa = await sistema.pausar();
  } catch (error) {
    avisar(`Sin actualizar: ${motivo(error)}`);
    return 'error';
  }

  try {
    opciones.guardar({ ...estado, enCurso });
    enCurso.respaldo = sistema.respaldarBase(enCurso.anterior);
    opciones.guardar({ ...estado, enCurso });
    if (actual !== nuevo) sistema.avanzar(nuevo);
    await sistema.instalarYCompilar();
    if (pausa) {
      enCurso.arrancado = true;
      opciones.guardar({ ...estado, enCurso });
      pausa.liberar();
      const problema = await sistema.comprobarSalud();
      if (problema) throw new Error(`La versión nueva no responde bien: ${problema}`);
    } else {
      avisar('El servicio no está corriendo: no se comprobó el arranque.');
    }
  } catch (error) {
    avisar(`La actualización falló: ${motivo(error)}`);
    try {
      // Si la versión nueva llegó a arrancar, la pausa ya se soltó y hay que pedir otra.
      await revertir(opciones, enCurso, enCurso.arrancado ? null : pausa);
    } catch (fallo) {
      // `enCurso` queda guardado: la próxima corrida vuelve a intentar la vuelta atrás.
      avisar(`No se pudo volver atrás: ${motivo(fallo)}`);
      opciones.guardar(
        conFalloDeRecuperacion({ ...estado, fallido: nuevo, enCurso }, motivo(fallo)),
      );
      return 'error';
    }
    opciones.guardar({ instalado: enCurso.anterior, fallido: nuevo });
    return 'revertida';
  } finally {
    pausa?.liberar();
  }

  opciones.guardar({ instalado: nuevo });
  avisar(`Actualizada a ${corto(nuevo)}.`);
  return 'actualizada';
}
