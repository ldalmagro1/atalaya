/**
 * `npm run secretos -- set|delete|list <nombre>` y `migrar` (ATAL-94, FIX-05). Por defecto opera
 * sobre el Administrador de credenciales de tu usuario (`SECRETS_BACKEND=os`). Con
 * `--almacen equipo` (lo usa `npm run secretos:servicio`, como administrador) opera sobre el
 * almacén de equipo de la instalación (`SECRETS_BACKEND=machine`), que lee la cuenta del servicio.
 * El valor se pide sin eco y nunca va como argumento.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import {
  createMachineStore,
  createOsSecretStore,
  installationId,
  loadKeyring,
  machineStoreDir,
} from '../packages/core/src/secrets/index.ts';
import { ejecutar, USO, type Contexto } from './secretos/comandos.ts';
import { confirmar, leerOculto } from './secretos/consola.ts';

const RAIZ = resolve(import.meta.dirname, '..');
const archivoEnv = resolve(RAIZ, '.env');

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { almacen: { type: 'string' } },
});

let codigo = 1;
try {
  const [comando, ...args] = positionals;
  if (values.almacen !== undefined && values.almacen !== 'usuario' && values.almacen !== 'equipo') {
    throw new Error('--almacen debe ser usuario o equipo');
  }
  const equipo = values.almacen === 'equipo';
  if (comando === 'ruta-equipo') {
    // Lo usa tareas.ps1 para crear la carpeta con sus permisos antes de escribir en ella.
    console.log(machineStoreDir(installationId(RAIZ)));
    process.exit(0);
  }
  const contexto: Contexto = {
    almacen: equipo
      ? createMachineStore({ root: RAIZ, env: {} })
      : createOsSecretStore({ keyring: await loadKeyring(), installation: installationId(RAIZ) }),
    backend: equipo ? 'machine' : 'os',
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
    imprimir: (linea) => console.log(linea),
  };
  codigo = await ejecutar(contexto, comando, args);
} catch (error) {
  console.error(error instanceof Error ? error.message : 'Error desconocido');
  if (positionals.length === 0) console.error(USO);
}
process.exit(codigo);
