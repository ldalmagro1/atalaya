import { readdirSync } from 'node:fs';
import { join } from 'node:path';

/** Extensiones binarias que los chequeos de texto no leen (fuentes e imágenes). */
const BINARIOS = /\.(woff2?|ttf|otf|eot|png|jpe?g|gif|webp|avif|ico)$/i;

/** Todos los archivos de texto bajo `carpeta`, con su ruta completa. */
export function archivosDeTexto(carpeta: string): string[] {
  return readdirSync(carpeta, { recursive: true, withFileTypes: true })
    .filter((entrada) => entrada.isFile() && !BINARIOS.test(entrada.name))
    .map((entrada) => join(entrada.parentPath, entrada.name))
    .sort();
}
