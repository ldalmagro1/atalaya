/**
 * `npm run check:bundle`: falla si la web compilada contiene un marcador del CI, un prefijo de
 * token conocido o un acceso a una variable secreta. Nunca imprime el valor encontrado.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { archivosDeTexto } from './archivos.ts';

/** Variables secretas de `.env.example`. El job Bundle compila con un marcador en cada una. */
export const VARIABLES_SECRETAS = [
  'INTERNAL_TOKEN',
  'GITHUB_TOKEN',
  'JIRA_API_TOKEN',
  'JIRA_EMAIL',
];

interface Patron {
  nombre: string;
  expresion: RegExp;
}

const prefijo = (nombre: string, expresion = new RegExp(nombre)): Patron => ({
  nombre: `token «${nombre}»`,
  expresion,
});

/**
 * La web puede nombrar una variable en un texto de ayuda; lo que delata una fuga es leerla del
 * entorno o asignarle un valor.
 */
function accesos(variable: string): Patron[] {
  const comilla = '["\'`]';
  return [
    {
      nombre: `lectura de ${variable} del entorno`,
      expresion: new RegExp(
        `\\benv(?:\\??\\.|(?:\\?\\.)?\\[\\s*${comilla})${variable}(?![A-Za-z0-9_])`,
      ),
    },
    {
      nombre: `valor asignado a ${variable}`,
      // `X="valor"` o `X: "valor"`; sin comillas, solo la forma de un `.env` (`X=valor`).
      expresion: new RegExp(
        `${variable}(?:${comilla}?\\s*[=:]\\s*${comilla}[^"'\`\\n]+${comilla}|=[^\\s"'\`=])`,
      ),
    },
  ];
}

export const PATRONES: Patron[] = [
  { nombre: 'marcador del CI «atalaya-ci-marker-»', expresion: /atalaya-ci-marker-/i },
  prefijo('ghp_'),
  prefijo('github_pat_'),
  prefijo('gho_'),
  prefijo('sk-ant-'),
  // Slack: el formato real, para no confundir tres letras sueltas del código minificado.
  prefijo('xox', /xox[abprs]-/),
  prefijo('ATATT'),
  ...VARIABLES_SECRETAS.flatMap(accesos),
];

export interface Hallazgo {
  archivo: string;
  patron: string;
}

export function revisarBundle(carpeta: string): Hallazgo[] {
  return archivosDeTexto(carpeta).flatMap((ruta) => {
    const texto = readFileSync(ruta, 'utf8');
    return PATRONES.filter(({ expresion }) => expresion.test(texto)).map(({ nombre }) => ({
      archivo: relative(carpeta, ruta).replaceAll('\\', '/'),
      patron: nombre,
    }));
  });
}

if (import.meta.main) {
  const carpeta = resolve(import.meta.dirname, '..', 'web', 'dist');
  if (!existsSync(join(carpeta, 'index.html'))) {
    console.error('No existe web/dist. Compila antes con «npm run build -w @atalaya/web».');
    process.exit(1);
  }
  const hallazgos = revisarBundle(carpeta);
  for (const { archivo, patron } of hallazgos) console.error(`web/dist/${archivo}: ${patron}`);
  if (hallazgos.length > 0) {
    console.error('El bundle de la web no puede llevar secretos: quítalos y vuelve a compilar.');
    process.exit(1);
  }
  console.log('Bundle de la web sin secretos.');
}
