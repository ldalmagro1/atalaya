/**
 * `npm run respaldo:restaurar`
 *   sin argumentos                  lista las copias.
 *   -- <copia>                      reemplaza la base de la instalación: pide confirmar, deja el
 *                                   pedido y muestra lo que hace el servicio.
 *   -- <copia> --destino <carpeta>  la deja como `atalaya.db` en una carpeta sin base, sin tocar
 *                                   la instalación. `<copia>` puede ser una ruta.
 */
import { randomUUID } from 'node:crypto';
import { existsSync, rmSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { parseArgs } from 'node:util';
import { leerAjustes } from './ajustes.ts';
import { consultarServicio, escribirJson, leerSenal } from './coordinacion.ts';
import { leerNombre, listarCopias, validarCopia } from './respaldo.ts';
import { leerResultado, restaurarEnCarpeta, VIGENCIA_PEDIDO_MS } from './restauracion.ts';

/** Dos arranques con su comprobación de salud (3 minutos cada uno) y margen. */
const PLAZO_MS = 10 * 60_000;
const fechaLocal = (momento: number) => new Date(momento).toLocaleString('es-AR');

const { values, positionals } = parseArgs({
  options: { destino: { type: 'string' } },
  allowPositionals: true,
});
const ajustes = leerAjustes();
const [elegida] = positionals;

function listar(): void {
  const copias = listarCopias(ajustes.copias);
  if (copias.length === 0) {
    console.log(`No hay copias en ${ajustes.copias}.`);
    return;
  }
  console.log(`Copias en ${ajustes.copias}, de la más nueva a la más vieja:`);
  for (const { nombre, fecha, previa } of copias) {
    const { size } = statSync(join(ajustes.copias, nombre));
    const nota = previa ? ', base anterior a una restauración' : '';
    console.log(`  ${nombre}  (${fechaLocal(fecha)}, ${Math.ceil(size / 1024)} KB${nota})`);
  }
  console.log('Para restaurar: npm run respaldo:restaurar -- <copia> [--destino <carpeta>]');
}

/** Un nombre de la carpeta de respaldos o una ruta (por ejemplo, bajada de Drive). */
function rutaDeCopia(texto: string): string {
  const enCarpeta = join(ajustes.copias, texto);
  return leerNombre(texto) && existsSync(enCarpeta) ? enCarpeta : resolve(texto);
}

async function confirmar(pregunta: string): Promise<boolean> {
  const consola = createInterface({ input: process.stdin, output: process.stdout });
  const cerrada = new Promise<string>((resolver) => consola.once('close', () => resolver('')));
  try {
    const respuesta = await Promise.race([consola.question(pregunta), cerrada]);
    return respuesta.trim().toLowerCase() === 'restaurar';
  } finally {
    consola.close();
  }
}

async function enLaInstalacion(nombre: string): Promise<void> {
  const copia = leerNombre(nombre);
  if (!copia || !existsSync(join(ajustes.copias, nombre))) {
    throw new Error(
      `«${nombre}» no es una copia de ${ajustes.copias}. Cópiala ahí o usa --destino.`,
    );
  }
  validarCopia(join(ajustes.copias, nombre));
  const { motivo } = consultarServicio(ajustes.informe);
  if (motivo) throw new Error(`La restauración la hace el servicio, y ${motivo}.`);
  if (leerSenal(ajustes.senal)) throw new Error('Hay una actualización en marcha: espera.');

  console.log(`Se va a reemplazar la base por la copia del ${fechaLocal(copia.fecha)}.`);
  console.log('Lo posterior a esa fecha se pierde; la base actual se guarda como otra copia.');
  if (!(await confirmar('Escribe «restaurar» para confirmar: '))) {
    console.log('Cancelado: no se tocó nada.');
    process.exitCode = 1;
    return;
  }

  const id = randomUUID();
  if (!escribirJson(ajustes.pedidoCopia, { id, copia: nombre, momento: Date.now() })) {
    throw new Error('No se pudo dejar el pedido.');
  }
  console.log('Pedido enviado al servicio.');
  const inicio = Date.now();
  let mostrado = '';
  try {
    for (;;) {
      await new Promise((seguir) => setTimeout(seguir, 500));
      const resultado = leerResultado(ajustes.restauracion);
      if (resultado?.id === id) {
        const linea = `Restauración (${resultado.estado}): ${resultado.detalle}`;
        if (linea !== mostrado) console.log((mostrado = linea));
        if (resultado.estado !== 'en-curso') {
          process.exitCode = resultado.estado === 'hecha' ? 0 : 1;
          return;
        }
      } else if (Date.now() - inicio > VIGENCIA_PEDIDO_MS) {
        throw new Error('El servicio no atendió el pedido: mira «npm run servicio:estado».');
      }
      if (Date.now() - inicio > PLAZO_MS) {
        throw new Error('Sin resultado a tiempo: mira data/logs/servicio.log.');
      }
    }
  } finally {
    rmSync(ajustes.pedidoCopia, { force: true });
  }
}

async function main(): Promise<void> {
  if (!elegida) return listar();
  if (values.destino === undefined) return enLaInstalacion(elegida);
  const base = restaurarEnCarpeta(rutaDeCopia(elegida), values.destino);
  console.log(`Copia restaurada en ${base}.`);
  console.log(`Para arrancar con esos datos, pon DB_PATH=${base} en el .env o en el entorno.`);
}

main().catch((error: Error) => {
  console.error(error.message);
  process.exitCode = 1;
});
