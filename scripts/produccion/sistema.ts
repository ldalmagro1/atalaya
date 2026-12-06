import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { existsSync, lstatSync } from 'node:fs';
import { basename, delimiter, dirname, join, resolve } from 'node:path';
import type { Sistema } from './actualizador.ts';
import type { Ajustes } from './ajustes.ts';
import { LIMITE_BARRIDO_MS } from './barrido.ts';
import { respaldarBase, restaurarBase } from './base.ts';
import { consultarServicio, type Emisor } from './coordinacion.ts';
import type { Registro } from './registro.ts';
import { rutaGit } from './programas.ts';
import { volverAtras } from './reparar-git.ts';
import { esperarSalud, problemaDeSalud } from './salud.ts';

const LIMITE_COMANDO_MS = 15 * 60_000;

/** `npm-cli.js` de la instalación de Node en uso, para no depender del PATH ni de una consola. */
function npmCli(): string {
  const carpeta = dirname(process.execPath);
  const candidatos = [
    join(carpeta, 'node_modules', 'npm', 'bin', 'npm-cli.js'),
    join(carpeta, '..', 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js'),
    process.env['npm_execpath'] ?? '',
  ];
  const encontrado = candidatos.find((ruta) => ruta !== '' && existsSync(ruta));
  if (!encontrado) throw new Error('No se encontró npm junto a Node.');
  return encontrado;
}

/** Entorno con la carpeta de este Node al principio del PATH. */
function entornoConNode(): NodeJS.ProcessEnv {
  const env = { ...process.env };
  const clave = Object.keys(env).find((nombre) => nombre.toUpperCase() === 'PATH') ?? 'PATH';
  env[clave] = `${dirname(process.execPath)}${delimiter}${env[clave] ?? ''}`;
  return env;
}

function npm({ raiz, cacheNpm }: Ajustes, args: string[], registro: Registro): Promise<void> {
  registro.linea(`> npm ${args.join(' ')}`);
  return new Promise((resolver, rechazar) => {
    const hijo = spawn(process.execPath, [npmCli(), ...args], {
      cwd: raiz,
      // Caché propia: la cuenta de actualización no comparte la de nadie.
      env: { ...entornoConNode(), npm_config_cache: cacheNpm },
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: LIMITE_COMANDO_MS,
      windowsHide: true,
    });
    hijo.stdout.on('data', (dato: Buffer) => registro.escribir(dato));
    hijo.stderr.on('data', (dato: Buffer) => registro.escribir(dato));
    hijo.once('error', rechazar);
    hijo.once('close', (codigo) =>
      codigo === 0
        ? resolver()
        : rechazar(new Error(`«npm ${args.join(' ')}» falló (ver ${registro.ruta}).`)),
    );
  });
}

/**
 * Plazo para que el servicio cumpla la pausa. La confirma recién después del primer barrido de
 * procesos sueltos, así que tiene que alcanzar para el más lento: detener a los hijos (a los 10 s
 * se los fuerza) más el tope del barrido, con margen. Con 30 s, un barrido lento con la cuenta del
 * servicio hacía fallar todas las actualizaciones.
 */
export const PLAZO_PAUSA_MS = LIMITE_BARRIDO_MS + 30_000;

export interface OpcionesPausa {
  /** Espera a un servicio que se está relanzando. */
  relanzamientoMs?: number;
  /** Espera a que el servicio cumpla la pausa. */
  pausaMs?: number;
  intervaloMs?: number;
  problema?: typeof problemaDeSalud;
}

/**
 * Detiene los servicios y comprueba que nada siga respondiendo: copiar una base en uso no es
 * seguro. El error dice por qué no se pudo contar con el servicio.
 */
export async function pausarServicio(
  ajustes: Ajustes,
  emisor: Emisor,
  huboServicio: boolean,
  {
    relanzamientoMs = 90_000,
    pausaMs = PLAZO_PAUSA_MS,
    intervaloMs = 500,
    problema = problemaDeSalud,
  }: OpcionesPausa = {},
) {
  const dormir = () => new Promise((seguir) => setTimeout(seguir, intervaloMs));
  const puerto = ajustes.puertoGateway;
  const responde = async () => (await problema(puerto)) !== 'el gateway no responde';

  // Si ya se lo vio en esta corrida y no está, se está relanzando porque cambiaron sus scripts:
  // se espera a la tarea programada, que lo vuelve a lanzar cada minuto.
  const limiteRelanzamiento = Date.now() + (huboServicio ? relanzamientoMs : 0);
  let consulta = consultarServicio(ajustes.informe);
  while (!consulta.informe && Date.now() < limiteRelanzamiento) {
    await dormir();
    consulta = consultarServicio(ajustes.informe);
  }
  if (!consulta.informe) {
    if (!(await responde())) return { pausa: null, habiaServicio: false };
    throw new Error(
      `El puerto ${puerto} responde, pero no se puede contar con el servicio: ${consulta.motivo}. ` +
        'Si es «npm run dev» u otro proceso, deténlo.',
    );
  }

  const pausa = emisor.pausar();
  try {
    const limite = Date.now() + pausaMs;
    for (;;) {
      consulta = consultarServicio(ajustes.informe);
      if (consulta.informe?.pausa === pausa.id) break;
      if (Date.now() >= limite) {
        throw new Error(
          `El servicio no cumplió la pausa a tiempo${consulta.motivo ? `: ${consulta.motivo}` : ''}.`,
        );
      }
      await dormir();
    }
    if (await responde()) {
      throw new Error(`Hay un gateway fuera del servicio en el puerto ${puerto}: deténlo.`);
    }
  } catch (error) {
    pausa.liberar();
    throw error;
  }
  if (consulta.informe.detenidoPorUsuario) {
    pausa.liberar();
    return { pausa: null, habiaServicio: true };
  }
  return { pausa, habiaServicio: true };
}

export interface OpcionesRestauracion {
  esperaMs?: number;
  intervaloMs?: number;
}

/**
 * Le pide al servicio que restaure la base y espera su respuesta. La actualización no escribe en
 * `data/`: ahí escribe el servicio, y un enlace plantado llevaría la escritura a otro archivo.
 */
export async function pedirRestauracion(
  ajustes: Ajustes,
  emisor: Emisor,
  respaldo: string | null,
  { esperaMs = 60_000, intervaloMs = 500 }: OpcionesRestauracion = {},
): Promise<void> {
  if (respaldo !== null && resolve(dirname(respaldo)) !== resolve(ajustes.respaldos)) {
    throw new Error(`El respaldo ${respaldo} no está en ${ajustes.respaldos}.`);
  }
  const pedido = emisor.restaurar(respaldo === null ? null : basename(respaldo));
  try {
    const limite = Date.now() + esperaMs;
    for (;;) {
      const { informe, motivo } = consultarServicio(ajustes.informe);
      const hecha = informe?.restauracion;
      if (hecha?.id === pedido.id) {
        if (hecha.error) throw new Error(`El servicio no pudo restaurar la base: ${hecha.error}`);
        return;
      }
      if (Date.now() >= limite) {
        const detalle = motivo ? `: ${motivo}` : '';
        throw new Error(`El servicio no restauró la base a tiempo${detalle}.`);
      }
      await new Promise((seguir) => setTimeout(seguir, intervaloMs));
    }
  } finally {
    pedido.terminar();
  }
}

/** Con las cuentas separadas, `data/` debe tener el ancla del instalador antes de leerla. */
function exigirAncla(ajustes: Ajustes): void {
  if (!lstatSync(ajustes.ancla, { throwIfNoEntry: false })?.isFile()) {
    throw new Error(`Falta ${ajustes.ancla}: reinstala las tareas (ver la guía).`);
  }
}

/**
 * `porTarea`: corre con la cuenta de actualización, separada de la del servicio. Sin tareas
 * (`actualizar:local`), todo es de la misma persona y la base se restaura aquí.
 */
export function sistemaReal(
  ajustes: Ajustes,
  registro: Registro,
  emisor: Emisor,
  porTarea: boolean,
): Sistema {
  const { raiz } = ajustes;
  const ejecutableGit = rutaGit();
  const opcionesGit = {
    cwd: raiz,
    encoding: 'utf8',
    // Sin consola no hay a quién pedirle credenciales: que falle en lugar de quedarse esperando.
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
    timeout: LIMITE_COMANDO_MS,
    windowsHide: true,
  } as const;
  // El clon es del usuario y lo actualiza otra cuenta: se lo declara seguro solo en estos comandos.
  const seguro = ['-c', `safe.directory=${raiz.replaceAll('\\', '/')}`];
  const git = (...args: string[]) =>
    execFileSync(ejecutableGit, [...seguro, ...args], {
      ...opcionesGit,
      stdio: ['ignore', 'pipe', 'pipe'],
    }).trim();
  let huboServicio = false;

  return {
    rama: () => git('rev-parse', '--abbrev-ref', 'HEAD'),
    hayCambiosLocales: () => git('status', '--porcelain') !== '',
    traer: (rama) => void git('fetch', '--quiet', 'origin', rama),
    commit: (ref) => git('rev-parse', '--verify', `${ref}^{commit}`),
    esAncestro: (ancestro, descendiente) => {
      const { status, error } = spawnSync(
        ejecutableGit,
        [...seguro, 'merge-base', '--is-ancestor', ancestro, descendiente],
        opcionesGit,
      );
      if (status === 0 || status === 1) return status === 0;
      throw error ?? new Error('«git merge-base» falló.');
    },
    avanzar: (commit) => void git('merge', '--ff-only', '--quiet', commit),
    volver: (commit) => volverAtras(git, raiz, commit, (mensaje) => registro.linea(mensaje)),
    instalarYCompilar: async () => {
      // Sin scripts de instalación: `better-sqlite3` y `esbuild` traen sus binarios, y el
      // `node-gyp rebuild` implícito de npm exige Visual Studio en Windows aunque no haga falta.
      await npm(
        ajustes,
        ['ci', '--include=dev', '--ignore-scripts', '--no-audit', '--no-fund'],
        registro,
      );
      await npm(ajustes, ['run', 'build'], registro);
    },
    respaldarBase: (commit) => {
      if (porTarea) exigirAncla(ajustes);
      return respaldarBase(ajustes.base, ajustes.respaldos, commit.slice(0, 7));
    },
    restaurarBase: async (respaldo) => {
      if (porTarea) await pedirRestauracion(ajustes, emisor, respaldo);
      else restaurarBase(ajustes.base, respaldo);
    },
    pausar: async () => {
      const { pausa, habiaServicio } = await pausarServicio(ajustes, emisor, huboServicio);
      huboServicio ||= habiaServicio;
      return pausa;
    },
    comprobarSalud: () => esperarSalud({ puerto: ajustes.puertoGateway }),
  };
}
