/**
 * `npm run check:ui`: reglas de interfaz de `CLAUDE.md` sobre `web/src`. Es una búsqueda de texto:
 * también cuenta lo que aparezca en un comentario.
 */
import { readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { archivosDeTexto } from './archivos.ts';

const HTML_CRUDO = 'la UI no renderiza HTML crudo';

const REGLAS = [
  {
    mensaje: 'clase tipográfica prohibida',
    expresion:
      /(?<![\w-])(?:text-(?:xs|lg|[6-9]xl)|font-(?:medium|semibold|light|thin|extrabold|black|sans))(?![\w-])/g,
  },
  { mensaje: HTML_CRUDO, expresion: /rehype-raw/g },
  { mensaje: HTML_CRUDO, expresion: /dangerouslySetInnerHTML/g },
];

export interface Falta {
  archivo: string;
  linea: number;
  texto: string;
  mensaje: string;
}

export function revisarInterfaz(carpeta: string): Falta[] {
  return archivosDeTexto(carpeta).flatMap((ruta) =>
    readFileSync(ruta, 'utf8')
      .split('\n')
      .flatMap((contenido, indice) =>
        REGLAS.flatMap(({ expresion, mensaje }) =>
          Array.from(contenido.matchAll(expresion), ([texto]) => ({
            archivo: relative(carpeta, ruta).replaceAll('\\', '/'),
            linea: indice + 1,
            texto,
            mensaje,
          })),
        ),
      ),
  );
}

if (import.meta.main) {
  const faltas = revisarInterfaz(join(resolve(import.meta.dirname, '..'), 'web', 'src'));
  for (const { archivo, linea, texto, mensaje } of faltas) {
    console.error(`web/src/${archivo}:${linea}: «${texto}» (${mensaje})`);
  }
  if (faltas.length > 0) {
    console.error('Revisa la sección «Interfaz (web/)» de CLAUDE.md.');
    process.exit(1);
  }
  console.log('Reglas de interfaz cumplidas.');
}
