/** Una corrida de `npm run actualizar`; vive aparte de `actualizar.ts` para poder probarla. */
import { actualizar, type Opciones, type Resultado, type Sistema } from './actualizador.ts';
import type { Ajustes } from './ajustes.ts';
import { Emisor, leerSenal } from './coordinacion.ts';
import { esElevado } from './cuenta.ts';
import { guardarEstado, leerEstado } from './estado.ts';
import { Registro } from './registro.ts';
import { sistemaReal } from './sistema.ts';

export interface EntradaCorrida {
  ajustes: Ajustes;
  rama?: string;
  /** Por defecto, ¿corre como administrador? */
  elevado?: () => boolean;
  /** Por defecto, el sistema real. */
  sistema?: (registro: Registro, emisor: Emisor) => Sistema;
  /** Por defecto, la consola. */
  salida?: (mensaje: string) => void;
}

export const codigoDeSalida = (resultado: Resultado): number =>
  resultado === 'sin-cambios' || resultado === 'actualizada' ? 0 : 1;

export async function correr(entrada: EntradaCorrida): Promise<Resultado> {
  const { ajustes, rama, elevado = esElevado, salida = console.log } = entrada;
  const registro = new Registro(ajustes.logActualizacion);
  const avisar = (mensaje: string) => {
    registro.linea(mensaje);
    salida(mensaje);
  };
  if (elevado()) {
    avisar('No se actualiza como administrador: abre una consola normal.');
    return 'error';
  }
  if (leerSenal(ajustes.senal)) {
    avisar('Ya hay una actualización en marcha.');
    return 'error';
  }
  const emisor = new Emisor(ajustes.senal);
  emisor.abrir();
  const opciones: Opciones = {
    sistema: entrada.sistema?.(registro, emisor) ?? sistemaReal(ajustes, registro, emisor),
    leer: () => leerEstado(ajustes.estado),
    guardar: (estado) => guardarEstado(ajustes.estado, estado),
    avisar,
    ...(rama ? { rama } : {}),
  };
  try {
    const resultado = await actualizar(opciones);
    avisar(`Resultado: ${resultado}.`);
    return resultado;
  } catch (error) {
    avisar(`Error inesperado: ${error instanceof Error ? error.message : String(error)}`);
    return 'error';
  } finally {
    emisor.cerrar();
  }
}
