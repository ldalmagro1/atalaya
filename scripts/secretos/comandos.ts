/**
 * Comandos de `npm run secretos` (ATAL-94, FIX-05): cargar, borrar y listar los secretos del
 * almacén y migrar los del `.env`. Esta capa no toca la consola, el disco ni el almacén real:
 * recibe todo en el `Contexto`, así que los tests usan dobles. Nunca imprime un valor.
 */
import { parseEnv } from 'node:util';
import {
  parseSecretName,
  SECRET_NAMES,
  type SecretName,
  type SecretStore,
} from '../../packages/core/src/secrets/index.ts';

export class ErrorDeUso extends Error {}

/** Valor de `SECRETS_BACKEND` que activa cada almacén: `os` (tu usuario) o `machine` (equipo). */
export type Almacen = 'os' | 'machine';

export interface Contexto {
  almacen: SecretStore;
  /** Qué escribir en `SECRETS_BACKEND` al migrar. */
  backend: Almacen;
  /** Pide un valor sin eco. */
  leerOculto(pregunta: string): Promise<string>;
  confirmar(pregunta: string): Promise<boolean>;
  /** El `.env` de la instalación: `null` si no existe. */
  env: { leer(): string | null; escribir(texto: string): void };
  imprimir(linea: string): void;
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

/** Sin esto los servicios seguirían buscando los secretos en el `.env`. */
export function activarAlmacen(texto: string, backend: Almacen): string {
  const linea = /^([ \t]*SECRETS_BACKEND[ \t]*=).*$/m;
  if (linea.test(texto)) return texto.replace(linea, `$1${backend}`);
  const separador = texto === '' || texto.endsWith('\n') ? '' : '\n';
  return `${texto}${separador}SECRETS_BACKEND=${backend}\n`;
}

async function guardar(ctx: Contexto, args: string[]): Promise<number> {
  if (args.length !== 1) throw new ErrorDeUso('set pide un solo nombre');
  const nombre = parseSecretName(args[0]);
  const valor = await ctx.leerOculto(`Valor de ${nombre}: `);
  if (valor.trim() === '') throw new ErrorDeUso('El valor no puede estar vacío');
  ctx.almacen.set(nombre, valor.trim());
  ctx.imprimir(`Guardado ${nombre} en el almacén de secretos.`);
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

async function migrar(ctx: Contexto, args: string[]): Promise<number> {
  if (args.length !== 0) throw new ErrorDeUso('migrar no lleva argumentos');
  const texto = ctx.env.leer();
  if (texto === null) throw new ErrorDeUso('No hay .env que migrar');
  const nombres = secretosDelEnv(texto);
  if (nombres.length === 0) {
    ctx.imprimir('El .env no tiene secretos con valor: no hay nada que migrar.');
    return 0;
  }
  const pregunta = `Mover al almacén y dejar vacíos en el .env: ${nombres.join(', ')}. ¿Sigo?`;
  if (!(await ctx.confirmar(pregunta))) {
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
  ctx.env.escribir(activarAlmacen(vaciarEnv(texto, nombres), ctx.backend));
  ctx.imprimir(`El .env quedó sin esos valores y con SECRETS_BACKEND=${ctx.backend}.`);
  return 0;
}

export async function ejecutar(
  ctx: Contexto,
  comando: string | undefined,
  args: string[],
): Promise<number> {
  switch (comando) {
    case 'set':
      return guardar(ctx, args);
    case 'delete':
      return borrar(ctx, args);
    case 'list':
      return listar(ctx, args);
    case 'migrar':
      return migrar(ctx, args);
    default:
      throw new ErrorDeUso(comando ? `Comando desconocido: ${comando}` : 'Falta el comando');
  }
}
