/**
 * `npm run actualizar`: trae la rama instalada, compila, reinicia y comprueba, todo en este
 * proceso y con tu usuario. La actualización es siempre manual: ninguna tarea la lanza.
 *   --rama <n>    rama de la instalación (por defecto `main`); solo para probar.
 *   --tarea       lo pasaba la tarea «Actualizacion», que ya no existe. Una instalación anterior
 *                 puede tenerla registrada hasta reinstalar las tareas: no hace nada.
 */
import { parseArgs } from 'node:util';
import { leerAjustes } from './ajustes.ts';
import { codigoDeSalida, correr } from './corrida.ts';

const { values } = parseArgs({
  options: {
    rama: { type: 'string', default: 'main' },
    tarea: { type: 'boolean', default: false },
    // Las tareas viejas pueden traer `--hora`: se ignora.
    hora: { type: 'string' },
  },
});

// La tarea vieja no tiene nada que hacer: sin esto fallaría cada minuto hasta reinstalar.
if (!values.tarea) {
  process.exitCode = codigoDeSalida(await correr({ ajustes: leerAjustes(), rama: values.rama }));
}
