/**
 * `npm run secretos -- set|delete|list <nombre>` y `migrar` (ATAL-94). Opera siempre sobre el
 * almacén de credenciales del usuario de Windows que lo corre, sin importar SECRETS_BACKEND: para
 * la cuenta del servicio, ver `npm run secretos:servicio`. El valor se pide sin eco y nunca va
 * como argumento.
 */
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import {
  createOsSecretStore,
  installationId,
  loadKeyring,
} from '../packages/core/src/secrets/index.ts';
import { confirmar, leerOculto } from './secretos/consola.ts';
import { ejecutar, USO, type Contexto } from './secretos/comandos.ts';

const RAIZ = resolve(import.meta.dirname, '..');
const archivoEnv = resolve(RAIZ, '.env');

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    'valor-desde': { type: 'string' },
    resultado: { type: 'string' },
    'sin-vaciar': { type: 'boolean' },
    confirmado: { type: 'boolean' },
  },
});

const lineas: string[] = [];
const contexto: Contexto = {
  almacen: createOsSecretStore({
    keyring: await loadKeyring(),
    installation: installationId(RAIZ),
  }),
  leerOculto,
  confirmar,
  env: {
    leer: () => {
      try {
        return readFileSync(archivoEnv, 'utf8');
      } catch {
        return null;
      }
    },
    escribir: (texto) => writeFileSync(archivoEnv, texto, 'utf8'),
  },
  imprimir: (linea) => {
    lineas.push(linea);
    console.log(linea);
  },
};

let codigo = 1;
try {
  let valor: string | undefined;
  const archivoValor = values['valor-desde'];
  if (archivoValor) {
    // El valor llega por un archivo de un solo uso: se lee y se borra enseguida.
    try {
      valor = readFileSync(archivoValor, 'utf8').replace(/\r?\n$/, '');
    } finally {
      rmSync(archivoValor, { force: true });
    }
  }
  const [comando, ...args] = positionals;
  codigo = await ejecutar(contexto, comando, args, {
    valor,
    sinVaciar: values['sin-vaciar'],
    confirmado: values.confirmado,
  });
} catch (error) {
  const mensaje = error instanceof Error ? error.message : 'Error desconocido';
  lineas.push(mensaje);
  console.error(mensaje);
  if (positionals.length === 0) console.error(USO);
}
// La tarea de la cuenta de servicio no tiene consola: deja el resultado, sin valores, en un archivo.
if (values.resultado) {
  writeFileSync(values.resultado, JSON.stringify({ bien: codigo === 0, lineas }), 'utf8');
}
process.exit(codigo);
