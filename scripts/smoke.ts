/**
 * `npm run smoke`: compila, arranca la plataforma con el comando de producción sobre una base
 * temporal y comprueba la salud, la web, el 404 de la API y los respaldos: la copia automática, la
 * restauración con la plataforma en uso y el arranque desde una copia en un directorio nuevo.
 * Detiene todo, también si falla.
 */
import { execFileSync, execSync, spawn, type ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout as esperar } from 'node:timers/promises';
import { leerAjustes, RAIZ, type Ajustes } from './produccion/ajustes.ts';
import { consultarServicio } from './produccion/coordinacion.ts';
import { rutaSistema } from './produccion/programas.ts';
import { crearCopia, listarCopias } from './produccion/respaldo.ts';

/** Puertos propios: no chocan con `npm run dev` ni con una instalación permanente. */
const PUERTOS = {
  GATEWAY_PORT: 3901,
  PR_REVIEWER_PORT: 3911,
  SPRINT_MAP_PORT: 3916,
  TRACE_MATRIX_PORT: 3914,
};
const PLAZO_ARRANQUE_MS = 30_000;
const BASE_URL = `http://127.0.0.1:${PUERTOS.GATEWAY_PORT}`;

function puertoLibre(puerto: number): Promise<boolean> {
  return new Promise((resolver) => {
    const sonda = createServer();
    sonda.once('error', () => resolver(false));
    sonda.listen(puerto, '127.0.0.1', () => sonda.close(() => resolver(true)));
  });
}

function vivo(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
}

function matar(pid: number): void {
  try {
    process.kill(pid, 'SIGKILL');
  } catch {
    // Ya había terminado.
  }
}

/** Tamaño actual de cada log, para imprimir después solo lo de esta corrida. */
function tamanos(carpeta: string): Map<string, number> {
  if (!existsSync(carpeta)) return new Map();
  return new Map(
    readdirSync(carpeta)
      .filter((archivo) => archivo.endsWith('.log'))
      .map((archivo) => [archivo, statSync(join(carpeta, archivo)).size]),
  );
}

function imprimirLogs(carpeta: string, antes: Map<string, number>): void {
  for (const [archivo, tamano] of tamanos(carpeta)) {
    const previo = antes.get(archivo) ?? 0;
    // Si encogió, el log rotó: es todo de esta corrida.
    const nuevo = readFileSync(join(carpeta, archivo)).subarray(tamano < previo ? 0 : previo);
    console.error(`\n----- ${archivo} -----\n${nuevo.toString('utf8') || '(sin salida)'}`);
  }
}

async function pedir(ruta: string) {
  const respuesta = await fetch(`${BASE_URL}${ruta}`, { signal: AbortSignal.timeout(5000) });
  return {
    estado: respuesta.status,
    tipo: respuesta.headers.get('content-type') ?? '',
    cuerpo: await respuesta.text(),
  };
}

interface Salud {
  ok?: boolean;
  tools?: { id: string; ok: boolean }[];
  githubConfigured?: boolean;
}

function exigir(condicion: unknown, mensaje: string): asserts condicion {
  if (!condicion) throw new Error(mensaje);
}

/** Espera la salud y comprueba la web y la API. `seguir` lanza si hay que abandonar. */
async function comprobar(seguir: () => void): Promise<void> {
  const limite = Date.now() + PLAZO_ARRANQUE_MS;
  let ultima = 'sin respuesta';
  let salud: Salud | null = null;
  while (!salud) {
    seguir();
    try {
      const { estado, cuerpo } = await pedir('/api/health');
      ultima = `${estado} ${cuerpo}`;
      const leida = JSON.parse(cuerpo) as Salud;
      if (estado === 200 && leida.ok === true) salud = leida;
    } catch (error) {
      ultima = (error as Error).message;
    }
    if (!salud) {
      exigir(Date.now() < limite, `GET /api/health no quedó bien en 30 s. Última: ${ultima}`);
      await esperar(250);
    }
  }
  exigir(salud.tools?.length, 'GET /api/health no informa ninguna herramienta.');
  const caidas = salud.tools.filter((tool) => !tool.ok).map((tool) => tool.id);
  exigir(caidas.length === 0, `Herramientas que no responden ok: ${caidas.join(', ')}`);
  exigir(salud.githubConfigured === false, 'La prueba no debe usar un GITHUB_TOKEN real.');
  console.log(`Salud: bien (${salud.tools.map((tool) => tool.id).join(', ')}).`);

  const web = await pedir('/');
  const indice = readFileSync(join(RAIZ, 'web', 'dist', 'index.html'), 'utf8');
  exigir(
    web.estado === 200 && web.tipo.includes('text/html') && web.cuerpo === indice,
    `GET / no devolvió web/dist/index.html (${web.estado} ${web.tipo}).`,
  );
  console.log('Web: GET / devuelve index.html.');

  const inexistente = await pedir('/api/no-existe');
  let error: { code?: unknown; message?: unknown } = {};
  try {
    error = JSON.parse(inexistente.cuerpo) as typeof error;
  } catch {
    // Se informa abajo.
  }
  exigir(
    inexistente.estado === 404 &&
      typeof error.code === 'string' &&
      typeof error.message === 'string',
    `GET /api/no-existe debía dar 404 JSON y dio ${inexistente.estado} ${inexistente.tipo}.`,
  );
  console.log('API: una ruta inexistente responde 404 JSON.');
  await comprobarMcp();
}

/** Con los servicios compilados: Claude no recibe ninguna forma de publicar (ADR-002). */
async function comprobarMcp(): Promise<void> {
  const respuesta = await fetch(`${BASE_URL}/api/mcp/manifest`, {
    headers: { 'x-atalaya-client': 'mcp' },
    signal: AbortSignal.timeout(5000),
  });
  exigir(respuesta.status === 200, `GET /api/mcp/manifest dio ${respuesta.status}.`);
  const manifiesto = (await respuesta.json()) as {
    tools: { name: string; access: string }[];
    prompts: { name: string }[];
  };
  const nombres = [...manifiesto.tools, ...manifiesto.prompts].map(({ name }) => name);
  exigir(
    manifiesto.tools.some((tool) => tool.name === 'pr_reviewer_submit_review'),
    'El manifiesto MCP no incluye las herramientas del revisor.',
  );
  const publican = nombres.filter((nombre) => /publi/i.test(nombre));
  exigir(publican.length === 0, `El manifiesto MCP ofrece publicar: ${publican.join(', ')}.`);
  exigir(
    manifiesto.tools.every((tool) => tool.access === 'read' || tool.access === 'draft'),
    'El manifiesto MCP tiene una herramienta que no es de lectura ni de borrador.',
  );
  console.log('MCP: el manifiesto no ofrece publicar.');
}

/** Detiene el lanzador y sus servicios, y falla si algo sigue vivo. */
async function detener(hijo: ChildProcess, pids: Set<number>): Promise<void> {
  const pid = hijo.pid;
  const terminado = () => hijo.exitCode !== null || hijo.signalCode !== null;
  if (pid !== undefined && !terminado()) {
    if (process.platform === 'win32') {
      // Windows no tiene señales: se termina el árbol completo mientras el padre sigue vivo.
      try {
        execFileSync(rutaSistema('taskkill.exe'), ['/pid', String(pid), '/t', '/f'], {
          stdio: 'ignore',
        });
      } catch {
        // Pudo terminar entre la comprobación y la orden; abajo se verifica.
      }
    } else {
      hijo.kill('SIGTERM');
      for (let n = 0; n < 150 && !terminado(); n++) await esperar(100);
    }
  }
  // En Linux, lo que quede del grupo.
  if (pid !== undefined && process.platform !== 'win32') matar(-pid);
  for (const servicio of pids) if (vivo(servicio)) matar(servicio);

  const todos = [...pids, ...(pid === undefined ? [] : [pid])];
  for (let intento = 0; ; intento++) {
    const vivos = todos.filter(vivo);
    const ocupados: number[] = [];
    for (const puerto of Object.values(PUERTOS)) {
      if (!(await puertoLibre(puerto))) ocupados.push(puerto);
    }
    if (vivos.length === 0 && ocupados.length === 0) break;
    exigir(
      intento < 50,
      `Quedaron procesos colgados (pid: ${vivos.join(', ') || '-'}; puertos: ${ocupados.join(', ') || '-'}).`,
    );
    await esperar(100);
  }
  console.log('Todo detenido, sin procesos colgados.');
}

type Seguir = () => void;

/** Arranca la plataforma con el comando de producción, corre `pruebas` y detiene todo. */
async function conPlataforma(
  env: NodeJS.ProcessEnv,
  ajustes: Ajustes,
  pruebas: (seguir: Seguir) => Promise<void>,
): Promise<void> {
  for (const puerto of Object.values(PUERTOS)) {
    exigir(await puertoLibre(puerto), `El puerto ${puerto} está ocupado.`);
  }
  const antes = tamanos(ajustes.logs);
  const hijo = spawn(process.execPath, ['scripts/produccion/servicio.ts'], {
    cwd: RAIZ,
    env,
    stdio: 'inherit',
    // En Linux, un grupo propio permite terminar de una vez todo lo que haya lanzado.
    detached: process.platform !== 'win32',
  });
  let fallo: string | null = null;
  hijo.once('error', (error) => (fallo = error.message));
  let interrumpido = false;
  const interrumpir = () => (interrumpido = true);
  process.on('SIGINT', interrumpir);
  process.on('SIGTERM', interrumpir);

  const pids = new Set<number>();
  const anotarPids = () => {
    for (const { pid } of consultarServicio(ajustes.informe).informe?.servicios ?? []) {
      if (pid !== null) pids.add(pid);
    }
  };
  const seguir = () => {
    anotarPids();
    exigir(!interrumpido, 'Prueba interrumpida.');
    exigir(
      fallo === null && hijo.exitCode === null && hijo.signalCode === null,
      `El comando de producción terminó antes de tiempo (${fallo ?? hijo.exitCode}).`,
    );
  };
  let correcto = false;
  try {
    await comprobar(seguir);
    await pruebas(seguir);
    correcto = true;
  } finally {
    anotarPids();
    try {
      await detener(hijo, pids);
    } finally {
      // El informe es de esta prueba: si quedara, la siguiente creería que sigue corriendo.
      rmSync(ajustes.informe, { force: true });
      if (!correcto) imprimirLogs(ajustes.logs, antes);
      process.off('SIGINT', interrumpir);
      process.off('SIGTERM', interrumpir);
    }
  }
}

const REPO = { owner: 'ejemplo', name: 'repo-de-prueba' };

function cambiarBase(base: string, sql: string, ...valores: string[]): void {
  const db = new DatabaseSync(base, { timeout: 5000 });
  try {
    db.prepare(sql).run(...valores);
  } finally {
    db.close();
  }
}

async function estaElRepo(): Promise<boolean> {
  const { estado, cuerpo } = await pedir('/api/repos');
  exigir(estado === 200, `GET /api/repos dio ${estado}: ${cuerpo}`);
  const { repos } = JSON.parse(cuerpo) as { repos: { owner: string; name: string }[] };
  return repos.some((repo) => repo.owner === REPO.owner && repo.name === REPO.name);
}

/** Corre `npm run respaldo:restaurar` como lo haría el usuario, respondiendo la confirmación. */
async function restaurar(env: NodeJS.ProcessEnv, args: string[], seguir: Seguir): Promise<void> {
  const comando = spawn(process.execPath, ['scripts/produccion/restaurar.ts', ...args], {
    cwd: RAIZ,
    env,
    stdio: ['pipe', 'inherit', 'inherit'],
  });
  comando.stdin.end('restaurar\n');
  const vigilar = setInterval(() => {
    try {
      seguir();
    } catch {
      comando.kill();
    }
  }, 100);
  try {
    await new Promise<void>((resolver, rechazar) => {
      comando.once('error', rechazar);
      comando.once('exit', (codigo) =>
        codigo === 0 ? resolver() : rechazar(new Error(`La restauración terminó con ${codigo}.`)),
      );
    });
  } finally {
    clearInterval(vigilar);
  }
}

/** Con la plataforma en uso: copia automática, copia con datos y restauración sobre la base. */
async function probarRespaldos(
  env: NodeJS.ProcessEnv,
  ajustes: Ajustes,
  seguir: Seguir,
): Promise<string> {
  const limite = Date.now() + PLAZO_ARRANQUE_MS;
  while (listarCopias(ajustes.copias).length === 0) {
    seguir();
    exigir(Date.now() < limite, 'El servicio no hizo la copia automática en 30 s.');
    await esperar(250);
  }
  console.log('Respaldo: el servicio copió la base solo, con la plataforma en uso.');

  const insertar = 'INSERT INTO gateway_repos (owner, name, config_json) VALUES (?, ?, ?)';
  // La configuración de un repo recién dado de alta (`defaultRepoConfig` de contracts).
  const config = {
    version: 1,
    github: { defaultBranch: null },
    context: '',
    jira: null,
    tools: {},
  };
  cambiarBase(ajustes.base, insertar, REPO.owner, REPO.name, JSON.stringify(config));
  const copia = await crearCopia(ajustes.base, ajustes.copias);
  exigir(copia, 'No había base que copiar.');
  cambiarBase(ajustes.base, 'DELETE FROM gateway_repos');
  exigir(!(await estaElRepo()), 'El repositorio de prueba debía estar borrado.');

  await restaurar(env, [copia], seguir);
  await comprobar(seguir);
  exigir(await estaElRepo(), 'La restauración no recuperó el repositorio.');
  console.log('Restauración: la plataforma en uso volvió a los datos de la copia.');
  return copia;
}

async function main(): Promise<void> {
  execSync('npm run build', { cwd: RAIZ, stdio: 'inherit' });

  const temporal = mkdtempSync(join(tmpdir(), 'atalaya-smoke-'));
  // Las variables definidas en el entorno ganan al `.env`: vacías, no se usan las reales.
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    GATEWAY_PORT: String(PUERTOS.GATEWAY_PORT),
    PR_REVIEWER_PORT: String(PUERTOS.PR_REVIEWER_PORT),
    SPRINT_MAP_PORT: String(PUERTOS.SPRINT_MAP_PORT),
    TRACE_MATRIX_PORT: String(PUERTOS.TRACE_MATRIX_PORT),
    DB_PATH: join(temporal, 'atalaya.db'),
    BACKUP_DIR: join(temporal, 'respaldos'),
    INTERNAL_TOKEN: randomBytes(32).toString('hex'),
    GITHUB_TOKEN: '',
    JIRA_BASE_URL: '',
    JIRA_EMAIL: '',
    JIRA_API_TOKEN: '',
  };
  const ajustes = leerAjustes(RAIZ, env);
  try {
    exigir(
      !consultarServicio(ajustes.informe).informe,
      'Ya hay un servicio corriendo desde esta carpeta: detenlo antes de la prueba.',
    );
    exigir(
      !existsSync(ajustes.marcaDetenido),
      'El servicio está marcado como detenido: corre «npm run servicio:iniciar».',
    );

    let copia = '';
    try {
      await conPlataforma(env, ajustes, async (seguir) => {
        copia = await probarRespaldos(env, ajustes, seguir);
      });
    } finally {
      rmSync(ajustes.restauracion, { force: true });
    }

    const nueva = join(temporal, 'directorio-nuevo');
    await restaurar(env, [copia, '--destino', nueva], () => {});
    const envNuevo = { ...env, DB_PATH: join(nueva, 'atalaya.db') };
    await conPlataforma(envNuevo, leerAjustes(RAIZ, envNuevo), async () => {
      exigir(await estaElRepo(), 'La copia restaurada no tiene el repositorio.');
      console.log('Restauración: la plataforma arranca desde un directorio nuevo con esos datos.');
    });
    console.log('Prueba de arranque superada.');
  } finally {
    rmSync(temporal, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
}

if (import.meta.main) {
  main().catch((error: Error) => {
    console.error(`Prueba de arranque fallida: ${error.message}`);
    process.exit(1);
  });
}
