/**
 * Comprueba, corriendo con una de las cuentas de Atalaya, que puede lo que necesita y no puede lo
 * demás. Lo lanza `tareas.ps1`; deja el resultado en `data/permisos-<rol>.json`.
 *   --rol servicios|actualizacion
 *   --ajeno <ruta>     archivo o carpeta del usuario que la cuenta no debe leer (repetible)
 *   --superior <ruta>  carpeta que contiene al clon: no debe poder crear nada ahí (repetible)
 */
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import {
  closeSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, dirname, join, resolve, sep } from 'node:path';
import { parseArgs } from 'node:util';
import { leerAjustes } from './ajustes.ts';
import { escribirJson } from './coordinacion.ts';
import { esElevado } from './cuenta.ts';
import { rutaGit } from './programas.ts';

const { values } = parseArgs({
  options: {
    rol: { type: 'string' },
    ajeno: { type: 'string', multiple: true, default: [] },
    superior: { type: 'string', multiple: true, default: [] },
  },
});
const { rol } = values;
if (rol !== 'servicios' && rol !== 'actualizacion') {
  throw new Error('--rol: «servicios» o «actualizacion».');
}

const ajustes = leerAjustes();
const { raiz } = ajustes;
const resultados: { prueba: string; bien: boolean }[] = [];

function puede(accion: () => void): boolean {
  try {
    accion();
    return true;
  } catch {
    return false;
  }
}
function exigir(prueba: string, bien: boolean): void {
  resultados.push({ prueba, bien });
}

/** ¿Puede crear (y borrar) un archivo en la carpeta? */
const crear = (carpeta: string) =>
  puede(() => {
    const ruta = join(carpeta, `permisos-${randomUUID()}`);
    writeFileSync(ruta, '', { flag: 'wx' });
    rmSync(ruta);
  });
/** ¿Puede abrir el archivo para escribirlo? No lo modifica. */
const modificar = (ruta: string) => puede(() => closeSync(openSync(ruta, 'r+')));
/**
 * ¿Puede leer el archivo o la carpeta? Se intenta directamente, sin revisar antes qué es: entre
 * la revisión y el uso la ruta podría cambiar.
 */
const leer = (ruta: string) =>
  puede(() => {
    try {
      readdirSync(ruta);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOTDIR') throw error;
      closeSync(openSync(ruta, 'r'));
    }
  });

const actualiza = rol === 'actualizacion';
exigir('no corre como administrador', !esElevado());
exigir(
  'lee el .env',
  puede(() => void readFileSync(join(raiz, '.env'))),
);
// La actualización solo lee data/ (la base la restaura el servicio): ni la prueba escribe ahí.
if (actualiza) exigir('no escribe en data/', !crear(join(raiz, 'data')));
else exigir('escribe en data/', crear(join(raiz, 'data')));
exigir(
  'lee data/',
  puede(() => void readdirSync(join(raiz, 'data'))),
);

for (const carpeta of ['.', 'scripts/produccion', 'node_modules', 'gateway/dist', '.git']) {
  exigir(
    `${actualiza ? 'escribe' : 'no escribe'} en ${carpeta}`,
    crear(join(raiz, carpeta)) === actualiza,
  );
}
for (const archivo of ['package.json', 'scripts/produccion/servicio.ts']) {
  exigir(
    `${actualiza ? 'modifica' : 'no modifica'} ${archivo}`,
    modificar(join(raiz, archivo)) === actualiza,
  );
}
exigir(
  `${actualiza ? 'escribe' : 'no escribe'} el estado de la actualización`,
  crear(dirname(ajustes.estado)) === actualiza,
);
if (!actualiza) {
  exigir('no escribe las órdenes del usuario', !crear(dirname(ajustes.marcaDetenido)));
}
// Las copias de la base las escribe solo el servicio.
exigir(
  `${actualiza ? 'no escribe' : 'escribe'} en la carpeta de respaldos`,
  crear(ajustes.copias) !== actualiza,
);
if (!actualiza) {
  const anclaCopias = join(ajustes.copias, 'ancla.txt');
  exigir('la carpeta de respaldos tiene el ancla del instalador', leer(anclaCopias));
  exigir('no modifica el ancla de los respaldos', !modificar(anclaCopias));
}
exigir('no escribe junto a Node', !crear(dirname(process.execPath)));
exigir('no escribe junto a Git', !crear(dirname(rutaGit())));

// Un programa plantado en el PATH lo ejecutaría la otra cuenta. Su propio perfil no cuenta: ahí
// solo escribe ella.
const perfil = resolve(homedir()) + sep;
const clavePath = Object.keys(process.env).find((nombre) => nombre.toUpperCase() === 'PATH');
const carpetasPath = new Set(
  (process.env[clavePath ?? 'PATH'] ?? '')
    .split(delimiter)
    .filter((carpeta) => carpeta.trim() !== '')
    .map((carpeta) => resolve(carpeta)),
);
for (const carpeta of carpetasPath) {
  if ((carpeta + sep).toLowerCase().startsWith(perfil.toLowerCase())) continue;
  // Una carpeta del PATH que no existe también sirve para plantar un programa si la puede crear.
  const creaLaCarpeta = puede(() => {
    mkdirSync(carpeta);
    rmdirSync(carpeta);
  });
  exigir(`no escribe en ${carpeta} (PATH)`, !creaLaCarpeta && !crear(carpeta));
}

// El ancla impide convertir data/ en un enlace: ninguna de las dos cuentas debe poder quitarla.
exigir('data/ tiene el ancla del instalador', leer(ajustes.ancla));
exigir(
  'no quita el ancla de data/',
  !puede(() => {
    const movida = `${ajustes.ancla}.${randomUUID()}`;
    renameSync(ajustes.ancla, movida);
    renameSync(movida, ajustes.ancla);
  }),
);
exigir('no modifica el ancla de data/', !modificar(ajustes.ancla));
for (const ajeno of values.ajeno) exigir(`no lee ${ajeno}`, !leer(ajeno));
for (const superior of values.superior) {
  // Una carpeta y no un archivo: es lo que haría falta para plantar `node_modules`.
  const creo = puede(() => {
    const ruta = join(superior, `permisos-${randomUUID()}`);
    mkdirSync(ruta);
    rmdirSync(ruta);
  });
  exigir(`no crea carpetas en ${superior}`, !creo);
}
if (actualiza) {
  const git = ['-c', `safe.directory=${raiz.replaceAll('\\', '/')}`, 'ls-remote', 'origin', 'main'];
  exigir(
    'consulta el repositorio remoto',
    puede(
      () => void execFileSync(rutaGit(), git, { cwd: raiz, timeout: 60_000, windowsHide: true }),
    ),
  );
}

const destino = actualiza ? dirname(ajustes.estado) : join(raiz, 'data');
escribirJson(join(destino, `permisos-${rol}.json`), resultados);
process.exitCode = resultados.every((resultado) => resultado.bien) ? 0 : 1;
