/**
 * `npm start`: corre los servicios compilados, los relanza si se caen y guarda sus logs.
 * Con `--tarea` (lo pasa la tarea programada) sale cuando una actualización cambia estos scripts,
 * para que la tarea lo vuelva a lanzar con el código nuevo.
 */
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { leerAjustes } from './ajustes.ts';
import { direccion, escucharExclusivo, ocupado } from './canal.ts';
import { leerEstado } from './estado.ts';
import { Registro } from './registro.ts';
import { SERVICIOS, type Servicio } from './servicios.ts';
import { Supervisor, type Proceso } from './supervisor.ts';

const ajustes = leerAjustes();
const porTarea = process.argv.includes('--tarea');
const registro = new Registro(join(ajustes.logs, 'servicio.log'));
const avisar = (mensaje: string) => {
  registro.linea(mensaje);
  console.log(mensaje);
};

/** Huella de estos scripts: cambia si una actualización los modifica. */
function huella(): string {
  const hash = createHash('sha256');
  for (const archivo of readdirSync(import.meta.dirname).sort()) {
    hash.update(archivo).update(readFileSync(join(import.meta.dirname, archivo)));
  }
  return hash.digest('hex');
}
const huellaInicial = huella();

const logs = new Map(
  SERVICIOS.map(({ nombre }) => [nombre, new Registro(join(ajustes.logs, `${nombre}.log`))]),
);

function lanzar(servicio: Servicio): Proceso {
  const log = logs.get(servicio.nombre)!;
  const hijo = spawn(process.execPath, ['--enable-source-maps', servicio.entrada], {
    cwd: ajustes.raiz,
    env: { ...process.env, ...servicio.env },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });
  hijo.stdout.on('data', (dato: Buffer) => log.escribir(dato));
  hijo.stderr.on('data', (dato: Buffer) => log.escribir(dato));
  const fin = new Promise<string>((resolver) => {
    hijo.once('error', (error) => resolver(error.message));
    hijo.once('exit', (codigo, senal) => resolver(senal ?? `código ${codigo}`));
  });
  return {
    pid: hijo.pid,
    fin,
    terminar: () => {
      hijo.kill();
      const forzar = setTimeout(() => hijo.kill('SIGKILL'), 10_000);
      void fin.then(() => clearTimeout(forzar));
    },
  };
}

const supervisor = new Supervisor({
  servicios: SERVICIOS,
  lanzar,
  detenidoPorUsuario: () => existsSync(ajustes.marcaDetenido),
  avisar,
  recargar: () => {
    if (huella() === huellaInicial) return false;
    if (!porTarea) {
      avisar('Cambiaron los scripts de producción: reinicia «npm start» para usarlos.');
      return false;
    }
    avisar('Cambiaron los scripts de producción: se sale para que la tarea los vuelva a lanzar.');
    void supervisor.apagar().then(() => process.exit(0));
    return true;
  },
});

const canal = await escucharExclusivo(direccion(ajustes.raiz, 'servicio'), (socket) =>
  supervisor.atender(socket),
);
if (!canal) {
  console.log('El servicio ya está corriendo.');
  process.exit(0);
}
avisar('Servicio iniciado.');

for (const senal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(senal, () => {
    avisar(`Apagando (${senal}).`);
    void supervisor.apagar().then(() => process.exit(0));
  });
}

// Si una actualización quedó a medias, se deshace antes de arrancar: la versión nueva todavía no
// debe tocar la base. Si hay una actualización en marcha, es suya y no se interviene.
const actualizando = await ocupado(direccion(ajustes.raiz, 'actualizacion'));
if (!actualizando && leerEstado(ajustes.estado).enCurso) {
  void supervisor.pausar();
  avisar('Hay una actualización sin terminar: se recupera antes de arrancar.');
  const recuperacion = spawn(
    process.execPath,
    [join(import.meta.dirname, 'actualizar.ts'), '--recuperar'],
    { cwd: ajustes.raiz, stdio: 'ignore', windowsHide: true },
  );
  // La recuperación pide su propia pausa; esta se suelta cuando ya la tiene.
  let sostenida = true;
  const soltar = () => {
    if (!sostenida) return;
    sostenida = false;
    clearInterval(vigia);
    supervisor.reanudar();
  };
  const vigia = setInterval(() => {
    if (supervisor.cantidadDePausas() > 1) soltar();
  }, 50);
  recuperacion.once('exit', soltar);
  recuperacion.once('error', soltar);
}

supervisor.revisar();
// Detecta la marca de detenido (`npm run servicio:detener` e `iniciar`).
setInterval(() => supervisor.revisar(), 500);
