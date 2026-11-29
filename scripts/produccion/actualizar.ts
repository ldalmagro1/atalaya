/**
 * `npm run actualizar`: trae la rama instalada, compila, reinicia y comprueba. Si algo falla,
 * vuelve a la versión anterior.
 *   --auto        corrida programada: no reintenta un commit que ya falló.
 *   --recuperar   solo deshace una actualización que quedó a medias.
 *   --rama <n>    rama de la instalación (por defecto `main`); solo para probar.
 */
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { actualizar, recuperar, type Opciones } from './actualizador.ts';
import { leerAjustes } from './ajustes.ts';
import { direccion, escucharExclusivo } from './canal.ts';
import { guardarEstado, leerEstado } from './estado.ts';
import { Registro } from './registro.ts';
import { sistemaReal } from './sistema.ts';

const { values } = parseArgs({
  options: {
    auto: { type: 'boolean', default: false },
    recuperar: { type: 'boolean', default: false },
    rama: { type: 'string', default: 'main' },
  },
});

const ajustes = leerAjustes();
const registro = new Registro(join(ajustes.logs, 'actualizacion.log'));
const avisar = (mensaje: string) => {
  registro.linea(mensaje);
  console.log(mensaje);
};

const candado = await escucharExclusivo(direccion(ajustes.raiz, 'actualizacion'));
if (!candado) {
  avisar('Ya hay una actualización en marcha.');
  process.exit(1);
}

const opciones: Opciones = {
  sistema: sistemaReal(ajustes, registro),
  leer: () => leerEstado(ajustes.estado),
  guardar: (estado) => guardarEstado(ajustes.estado, estado),
  avisar,
  rama: values.rama,
  automatica: values.auto,
};

try {
  const resultado = await (values.recuperar ? recuperar(opciones) : actualizar(opciones));
  avisar(`Resultado: ${resultado}.`);
  process.exitCode = resultado === 'sin-cambios' || resultado === 'actualizada' ? 0 : 1;
} catch (error) {
  avisar(`Error inesperado: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
} finally {
  candado.close();
}
