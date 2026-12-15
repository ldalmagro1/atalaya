/**
 * `npm run actualizar`: trae la rama instalada, compila, reinicia y comprueba, todo en este
 * proceso y con tu usuario. La actualización es siempre manual: ninguna tarea la lanza.
 *   --rama <n>    rama de la instalación (por defecto `main`); solo para probar.
 *   --tarea       lo pasaba la tarea «Actualizacion», que ya no existe. Una instalación anterior
 *                 puede tenerla registrada hasta reinstalar las tareas: no hace nada.
 */
import { parseArgs } from 'node:util';
import { actualizar, type Opciones, type Resultado } from './actualizador.ts';
import { leerAjustes } from './ajustes.ts';
import { Emisor, leerSenal } from './coordinacion.ts';
import { esElevado } from './cuenta.ts';
import { guardarEstado, leerEstado } from './estado.ts';
import { Registro } from './registro.ts';
import { sistemaReal } from './sistema.ts';

const { values } = parseArgs({
  options: {
    rama: { type: 'string', default: 'main' },
    tarea: { type: 'boolean', default: false },
    // Las tareas viejas pueden traer `--hora`: se ignora.
    hora: { type: 'string' },
  },
});

async function correr(): Promise<Resultado> {
  const ajustes = leerAjustes();
  const registro = new Registro(ajustes.logActualizacion);
  const avisar = (mensaje: string) => {
    registro.linea(mensaje);
    console.log(mensaje);
  };
  if (esElevado()) {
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
    sistema: sistemaReal(ajustes, registro, emisor),
    leer: () => leerEstado(ajustes.estado),
    guardar: (estado) => guardarEstado(ajustes.estado, estado),
    avisar,
    rama: values.rama,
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

// La tarea vieja no tiene nada que hacer: sin esto fallaría cada minuto hasta reinstalar.
if (!values.tarea) {
  const resultado = await correr();
  process.exitCode = resultado === 'sin-cambios' || resultado === 'actualizada' ? 0 : 1;
}
