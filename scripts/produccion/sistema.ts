import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { delimiter, dirname, join } from 'node:path';
import type { Sistema } from './actualizador.ts';
import type { Ajustes } from './ajustes.ts';
import { respaldarBase, restaurarBase } from './base.ts';
import { consultarEstado, direccion, pedirPausa } from './canal.ts';
import type { Registro } from './registro.ts';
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

function npm(raiz: string, args: string[], registro: Registro): Promise<void> {
  registro.linea(`> npm ${args.join(' ')}`);
  return new Promise((resolver, rechazar) => {
    const hijo = spawn(process.execPath, [npmCli(), ...args], {
      cwd: raiz,
      env: entornoConNode(),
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

export function sistemaReal(ajustes: Ajustes, registro: Registro): Sistema {
  const { raiz } = ajustes;
  const opcionesGit = {
    cwd: raiz,
    encoding: 'utf8',
    // Sin consola no hay a quién pedirle credenciales: que falle en lugar de quedarse esperando.
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
    timeout: LIMITE_COMANDO_MS,
    windowsHide: true,
  } as const;
  const git = (...args: string[]) =>
    execFileSync('git', args, { ...opcionesGit, stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  const canal = direccion(raiz, 'servicio');
  let huboServicio = false;

  /**
   * Estado del servicio. Si ya se lo vio en esta corrida y no está, se está relanzando porque
   * cambiaron sus scripts: se espera a la tarea programada, que lo vuelve a lanzar cada minuto.
   */
  async function buscarServicio() {
    const limite = Date.now() + (huboServicio ? 90_000 : 0);
    for (;;) {
      const estado = await consultarEstado(canal).catch(() => null);
      if (estado) huboServicio = true;
      if (estado || Date.now() >= limite) return estado;
      await new Promise((seguir) => setTimeout(seguir, 1000));
    }
  }

  return {
    rama: () => git('rev-parse', '--abbrev-ref', 'HEAD'),
    hayCambiosLocales: () => git('status', '--porcelain') !== '',
    traer: (rama) => void git('fetch', '--quiet', 'origin', rama),
    commit: (ref) => git('rev-parse', '--verify', `${ref}^{commit}`),
    esAncestro: (ancestro, descendiente) => {
      const { status, error } = spawnSync(
        'git',
        ['merge-base', '--is-ancestor', ancestro, descendiente],
        opcionesGit,
      );
      if (status === 0 || status === 1) return status === 0;
      throw error ?? new Error('«git merge-base» falló.');
    },
    avanzar: (commit) => void git('merge', '--ff-only', '--quiet', commit),
    volver: (commit) => void git('reset', '--keep', '--quiet', commit),
    instalarYCompilar: async () => {
      // Sin scripts de instalación: `better-sqlite3` y `esbuild` traen sus binarios, y el
      // `node-gyp rebuild` implícito de npm exige Visual Studio en Windows aunque no haga falta.
      await npm(
        raiz,
        ['ci', '--include=dev', '--ignore-scripts', '--no-audit', '--no-fund'],
        registro,
      );
      await npm(raiz, ['run', 'build'], registro);
    },
    respaldarBase: (commit) => respaldarBase(ajustes.base, ajustes.respaldos, commit.slice(0, 7)),
    restaurarBase: (respaldo) => restaurarBase(ajustes.base, respaldo),
    pausar: async () => {
      const estado = await buscarServicio();
      const pausa = estado ? await pedirPausa(canal) : null;
      // Con los servicios detenidos nadie debe responder: copiar una base en uso no es seguro.
      const responde = (await problemaDeSalud(ajustes.puertoGateway)) !== 'el gateway no responde';
      if (responde) {
        pausa?.liberar();
        throw new Error(
          `Hay un gateway fuera del servicio en el puerto ${ajustes.puertoGateway}: deténlo.`,
        );
      }
      if (estado?.detenidoPorUsuario) {
        pausa?.liberar();
        return null;
      }
      return pausa;
    },
    comprobarSalud: () => esperarSalud({ puerto: ajustes.puertoGateway }),
  };
}
