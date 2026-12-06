/**
 * Comandos de `npm run secretos` (ATAL-94): cargar, borrar y listar los secretos del almacén de
 * credenciales del sistema y migrar los del `.env`. Esta capa no toca la consola, el disco ni el
 * almacén real: recibe todo en el `Contexto`, así que los tests usan dobles. Nunca imprime un valor.
 */
import { parseEnv } from 'node:util';
import {
  parseSecretName,
  SECRET_NAMES,
  type SecretName,
  type SecretStore,
} from '../../packages/core/src/secrets/index.ts';

export class ErrorDeUso extends Error {}

export interface Contexto {
  almacen: SecretStore;
  /** Pide un valor sin eco. */
  leerOculto(pregunta: string): Promise<string>;
  confirmar(pregunta: string): Promise<boolean>;
  /** El `.env` de la instalación: `null` si no existe. */
  env: { leer(): string | null; escribir(texto: string): void };
  imprimir(linea: string): void;
}

export interface Opciones {
  /** Valor ya leído de un archivo temporal (lo usa la tarea de la cuenta de servicio). */
  valor?: string;
  /** Migrar copia al almacén sin vaciar el `.env`. */
  sinVaciar?: boolean;
  /** No pedir confirmación (la pidió quien invoca). */
  confirmado?: boolean;
}

export const USO = [
  'Uso: npm run secretos -- <comando>',
  '  set <NOMBRE>      guarda un secreto (el valor se pide sin eco)',
  '  delete <NOMBRE>   borra un secreto',
  '  list              lista los nombres guardados (nunca los valores)',
  '  migrar            mueve al almacén los secretos del .env y los vacía',
  `Nombres válidos: ${SECRET_NAMES.join(', ')}`,
].join('\n');

/** Secretos con valor en el texto de un `.env`. */
export function secretosDelEnv(texto: string): SecretName[] {
  const valores = parseEnv(texto);
  return SECRET_NAMES.filter((nombre) => (valores[nombre] ?? '').trim() !== '');
}

const escapar = (nombre: string) => nombre.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Deja vacío el valor de cada nombre, sin tocar el resto del archivo. */
export function vaciarEnv(texto: string, nombres: readonly SecretName[]): string {
  let resultado = texto;
  for (const nombre of nombres) {
    resultado = resultado.replace(
      new RegExp(`^([ \\t]*(?:export[ \\t]+)?${escapar(nombre)}[ \\t]*=).*$`, 'gm'),
      '$1',
    );
  }
  return resultado;
}

/** Sin `SECRETS_BACKEND=os` los servicios seguirían buscando los secretos en el `.env`. */
export function activarAlmacen(texto: string): string {
  const linea = /^([ \t]*SECRETS_BACKEND[ \t]*=).*$/m;
  if (linea.test(texto)) return texto.replace(linea, '$1os');
  const separador = texto === '' || texto.endsWith('\n') ? '' : '\n';
  return `${texto}${separador}SECRETS_BACKEND=os\n`;
}

async function guardar(ctx: Contexto, args: string[], opciones: Opciones): Promise<number> {
  if (args.length !== 1) throw new ErrorDeUso('set pide un solo nombre');
  const nombre = parseSecretName(args[0]);
  const valor = opciones.valor ?? (await ctx.leerOculto(`Valor de ${nombre}: `));
  if (valor.trim() === '') throw new ErrorDeUso('El valor no puede estar vacío');
  ctx.almacen.set(nombre, valor.trim());
  ctx.imprimir(`Guardado ${nombre} en el almacén de credenciales.`);
  return 0;
}

function borrar(ctx: Contexto, args: string[]): number {
  if (args.length !== 1) throw new ErrorDeUso('delete pide un solo nombre');
  const nombre = parseSecretName(args[0]);
  ctx.imprimir(
    ctx.almacen.delete(nombre) ? `Borrado ${nombre}.` : `${nombre} no estaba en el almacén.`,
  );
  return 0;
}

function listar(ctx: Contexto, args: string[]): number {
  if (args.length !== 0) throw new ErrorDeUso('list no lleva argumentos');
  const nombres = ctx.almacen.list();
  if (nombres.length === 0) ctx.imprimir('(el almacén no tiene secretos)');
  for (const nombre of nombres) ctx.imprimir(nombre);
  return 0;
}

async function migrar(ctx: Contexto, args: string[], opciones: Opciones): Promise<number> {
  if (args.length !== 0) throw new ErrorDeUso('migrar no lleva argumentos');
  const texto = ctx.env.leer();
  if (texto === null) throw new ErrorDeUso('No hay .env que migrar');
  const nombres = secretosDelEnv(texto);
  if (nombres.length === 0) {
    ctx.imprimir('El .env no tiene secretos con valor: no hay nada que migrar.');
    return 0;
  }
  const accion = opciones.sinVaciar
    ? 'Copiar al almacén'
    : 'Mover al almacén y dejar vacíos en el .env';
  if (!opciones.confirmado && !(await ctx.confirmar(`${accion}: ${nombres.join(', ')}. ¿Sigo?`))) {
    ctx.imprimir('Cancelado: no se cambió nada.');
    return 1;
  }
  const valores = parseEnv(texto);
  for (const nombre of nombres) {
    const valor = (valores[nombre] ?? '').trim();
    ctx.almacen.set(nombre, valor);
    // Antes de tocar el .env se comprueba que el almacén devuelve lo mismo.
    if (ctx.almacen.get(nombre) !== valor) {
      throw new ErrorDeUso(`El almacén no devolvió ${nombre} tras guardarlo: no se cambió el .env`);
    }
    ctx.imprimir(`Migrado ${nombre}.`);
  }
  if (opciones.sinVaciar) return 0;
  ctx.env.escribir(activarAlmacen(vaciarEnv(texto, nombres)));
  ctx.imprimir('El .env quedó sin esos valores y con SECRETS_BACKEND=os.');
  return 0;
}

/** Deja vacíos en el `.env` los nombres indicados (después de migrar con `--sin-vaciar`). */
async function vaciar(ctx: Contexto, args: string[], opciones: Opciones): Promise<number> {
  if (args.length === 0) throw new ErrorDeUso('vaciar-env pide al menos un nombre');
  const nombres = args.map((nombre) => parseSecretName(nombre));
  const texto = ctx.env.leer();
  if (texto === null) throw new ErrorDeUso('No hay .env que vaciar');
  if (
    !opciones.confirmado &&
    !(await ctx.confirmar(`Vaciar en el .env: ${nombres.join(', ')}. ¿Sigo?`))
  ) {
    ctx.imprimir('Cancelado: no se cambió nada.');
    return 1;
  }
  ctx.env.escribir(activarAlmacen(vaciarEnv(texto, nombres)));
  ctx.imprimir('El .env quedó sin esos valores y con SECRETS_BACKEND=os.');
  return 0;
}

export async function ejecutar(
  ctx: Contexto,
  comando: string | undefined,
  args: string[],
  opciones: Opciones = {},
): Promise<number> {
  switch (comando) {
    case 'set':
      return guardar(ctx, args, opciones);
    case 'delete':
      return borrar(ctx, args);
    case 'list':
      return listar(ctx, args);
    case 'migrar':
      return migrar(ctx, args, opciones);
    case 'vaciar-env':
      return vaciar(ctx, args, opciones);
    default:
      throw new ErrorDeUso(comando ? `Comando desconocido: ${comando}` : 'Falta el comando');
  }
}
