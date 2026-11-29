/**
 * Canal local entre los procesos de producción: un named pipe en Windows y un socket Unix en el
 * resto. Sirve de candado (se libera solo si el proceso muere) y para pausar el servicio: la pausa
 * dura lo que dure la conexión, así que nunca queda pegada.
 */
import { createHash } from 'node:crypto';
import { rmSync } from 'node:fs';
import { createConnection, createServer, type Server, type Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** Dirección propia de cada instalación: dos clones no comparten canal. */
export function direccion(raiz: string, nombre: 'servicio' | 'actualizacion'): string {
  const id = createHash('sha256').update(raiz.toLowerCase()).digest('hex').slice(0, 12);
  return process.platform === 'win32'
    ? `\\\\.\\pipe\\atalaya-${id}-${nombre}`
    : join(tmpdir(), `atalaya-${id}-${nombre}.sock`);
}

function conectar(ruta: string): Promise<Socket | null> {
  return new Promise((resolver) => {
    const socket = createConnection(ruta);
    socket.once('connect', () => resolver(socket));
    socket.once('error', () => resolver(null));
  });
}

/** ¿Hay un proceso escuchando en el canal? */
export async function ocupado(ruta: string): Promise<boolean> {
  const socket = await conectar(ruta);
  socket?.destroy();
  return socket !== null;
}

/** Toma el canal. `null` si ya lo tiene otro proceso. */
export async function escucharExclusivo(
  ruta: string,
  alConectar: (socket: Socket) => void = (socket) => socket.end(),
): Promise<Server | null> {
  const intentar = () =>
    new Promise<Server | null>((resolver, rechazar) => {
      const servidor = createServer((socket) => {
        socket.on('error', () => socket.destroy());
        alConectar(socket);
      });
      servidor.once('error', (error: NodeJS.ErrnoException) =>
        error.code === 'EADDRINUSE' ? resolver(null) : rechazar(error),
      );
      servidor.listen(ruta, () => resolver(servidor));
    });

  const servidor = await intentar();
  if (servidor || process.platform === 'win32' || (await ocupado(ruta))) return servidor;
  // En Unix el archivo del socket sobrevive a un corte: si nadie atiende, se borra.
  rmSync(ruta, { force: true });
  return intentar();
}

function leerLinea(socket: Socket, esperaMs: number): Promise<string> {
  return new Promise((resolver, rechazar) => {
    let texto = '';
    const fin = (error: Error | null, linea = '') => {
      clearTimeout(reloj);
      socket.off('data', alLeer).off('close', alCerrar);
      if (error) rechazar(error);
      else resolver(linea);
    };
    const alLeer = (dato: Buffer) => {
      texto += dato.toString('utf8');
      const salto = texto.indexOf('\n');
      if (salto !== -1) fin(null, texto.slice(0, salto));
    };
    const alCerrar = () => fin(new Error('El servicio cerró el canal'));
    const reloj = setTimeout(() => fin(new Error('El servicio no respondió a tiempo')), esperaMs);
    socket.on('data', alLeer).on('close', alCerrar);
  });
}

export interface EstadoServicio {
  /** `detenido`: no queda ningún proceso de los servicios. */
  estado: 'corriendo' | 'detenido';
  detenidoPorUsuario: boolean;
  servicios: { nombre: string; pid: number | null; reinicios: number }[];
}

/** Estado del servicio, o `null` si no está corriendo. */
export async function consultarEstado(ruta: string): Promise<EstadoServicio | null> {
  const socket = await conectar(ruta);
  if (!socket) return null;
  try {
    socket.write('estado\n');
    return JSON.parse(await leerLinea(socket, 5000)) as EstadoServicio;
  } finally {
    socket.destroy();
  }
}

export interface Pausa {
  liberar(): void;
}

/** Detiene los servicios hasta que se llame a `liberar`. `null` si el servicio no está corriendo. */
export async function pedirPausa(ruta: string, esperaMs = 30_000): Promise<Pausa | null> {
  const socket = await conectar(ruta);
  if (!socket) return null;
  socket.on('error', () => socket.destroy());
  socket.write('pausar\n');
  try {
    await leerLinea(socket, esperaMs);
  } catch (error) {
    socket.destroy();
    throw error;
  }
  return { liberar: () => void socket.destroy() };
}
