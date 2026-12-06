/**
 * `npm start`: corre los servicios compilados, los relanza si se caen y guarda sus logs.
 * Con `--tarea` (lo pasa la tarea programada) se niega a correr elevado, y sale cuando una
 * actualización cambia estos scripts, para que la tarea lo vuelva a lanzar con el código nuevo.
 */
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { leerAjustes } from './ajustes.ts';
import { barrerProcesos, puedeBarrer } from './barrido.ts';
import { restaurarBase } from './base.ts';
import { consultarServicio, Coordinador, escribirJson, leerSenal } from './coordinacion.ts';
import { esElevado } from './cuenta.ts';
import { bloqueoDe, leerEstado } from './estado.ts';
import { Registro } from './registro.ts';
import { Respaldador } from './respaldo.ts';
import { leerPedidoDeCopia, Restaurador } from './restauracion.ts';
import { esperarSalud } from './salud.ts';
import { SERVICIOS, type Servicio } from './servicios.ts';
import { Supervisor, type Proceso } from './supervisor.ts';

const ajustes = leerAjustes();
const porTarea = process.argv.includes('--tarea');
const registro = new Registro(join(ajustes.logs, 'servicio.log'));
const avisar = (mensaje: string) => {
  registro.linea(mensaje);
  console.log(mensaje);
};

if (porTarea && esElevado()) {
  avisar('No se arranca: la tarea corre como administrador. Reinstala las tareas (ver la guía).');
  process.exit(1);
}
if (consultarServicio(ajustes.informe).informe) {
  console.log('El servicio ya está corriendo.');
  process.exit(0);
}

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

/** Detiene todo, avisa que ya no está y sale. */
function salir(): void {
  clearInterval(ciclo);
  void supervisor.apagar().then(() => {
    escribirJson(ajustes.informe, {
      latido: 0,
      pausa: null,
      restauracion: null,
      bloqueo: null,
      ...supervisor.estado(),
    });
    process.exit(0);
  });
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
    salir();
    return true;
  },
});
const respaldador = new Respaldador({ base: ajustes.base, carpeta: ajustes.copias, avisar });
const restaurador = new Restaurador({
  base: ajustes.base,
  carpeta: ajustes.copias,
  resultado: ajustes.restauracion,
  avisar,
  pausar: () => supervisor.pausar(),
  reanudar: () => supervisor.reanudar(),
  detenidoPorUsuario: () => existsSync(ajustes.marcaDetenido),
  comprobarSalud: () => esperarSalud({ puerto: ajustes.puertoGateway }),
  esperarCopia: () => respaldador.terminar(),
});
const coordinador = new Coordinador(supervisor, avisar, {
  ocupado: () => respaldador.ocupado,
  bloqueo: () => {
    try {
      return bloqueoDe(leerEstado(ajustes.estado));
    } catch {
      return null;
    }
  },
  // La base es de esta cuenta: la restaura el servicio y no la actualización (ver coordinacion.ts).
  // El nombre ya viene validado: no tiene separadores, así que no sale de `respaldos/`.
  restaurar: (respaldo) =>
    restaurarBase(ajustes.base, respaldo === null ? null : join(ajustes.respaldos, respaldo)),
  // Solo con la cuenta de servicios: con la de una persona terminaría sus programas.
  ...(puedeBarrer(porTarea) ? { barrer: () => barrerProcesos() } : {}),
});

/** ¿Quedó una actualización sin terminar? Ante un estado ilegible, mejor no arrancar. */
function aMedias(): boolean {
  try {
    return leerEstado(ajustes.estado).enCurso !== undefined;
  } catch {
    return true;
  }
}

function revisar(): void {
  const senal = leerSenal(ajustes.senal);
  const medias = aMedias();
  // Mientras restaura no se toma una pausa de la actualización: no se confirma y ella desiste.
  const ocupado = restaurador.ocupado;
  const informe = coordinador.revisar(ocupado ? null : senal, ocupado ? false : medias);
  escribirJson(ajustes.informe, informe);
  const bloqueado = senal !== null || medias;
  restaurador.revisar(leerPedidoDeCopia(ajustes.pedidoCopia), bloqueado);
  respaldador.revisar(!bloqueado && !restaurador.ocupado);
}

avisar('Servicio iniciado.');
for (const senal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(senal, () => {
    avisar(`Apagando (${senal}).`);
    salir();
  });
}
// Atiende las pausas y la marca de detenido, y publica el estado.
const ciclo = setInterval(revisar, 500);
revisar();
