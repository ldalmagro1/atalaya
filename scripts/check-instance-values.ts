/**
 * `npm run check:instance` (y el test que corre en `npm test`): falla si en el código, los
 * scripts, la guía de instalación o la web compilada reaparece un valor propio de una instalación
 * (ATAL-95): el dominio publicado, la cuenta de GitHub, una ruta de usuario de Windows, un sitio
 * de Jira real o un correo real. Cada instalación pone los suyos en el `.env`.
 *
 * Los valores que no pueden quedar escritos (correos, sitios reales) se buscan por formato, con
 * una lista de lo ficticio permitido, igual que el chequeo de fixtures de ATAL-48. Nunca imprime
 * el valor completo: los logs de CI son públicos.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

/** Sitios de Jira de ejemplo que sí pueden figurar (código, tests y guías). */
const SITIOS_FICTICIOS = new Set(['ejemplo', 'sitio', 'su-sitio', 'x', 'acme-equipo']);
/** Dominios de correo ficticios. */
const DOMINIOS_FICTICIOS = new Set([
  'ejemplo.com',
  'example.com',
  'example.org',
  'acme-equipo.com',
  'b.c',
]);
/** ¿El dominio de un correo es ficticio? Termina en `.test` o es uno de los de la lista. */
const correoFicticio = (dominio: string): boolean => {
  const minuscula = dominio.toLowerCase();
  return minuscula.endsWith('.test') || DOMINIOS_FICTICIOS.has(minuscula);
};
/** Carpetas de usuario genéricas de Windows. */
const USUARIOS_GENERICOS = new Set(['public', 'default', 'usuario', 'user', 'ejemplo', 'persona']);

const CORREO = /[A-Za-z0-9._%+-]+@([A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+)/g;
/** Palabras con puntos (posibles nombres de host). */
const NOMBRE_DE_HOST = /[a-z0-9-]+(?:\.[a-z0-9-]+)+/gi;

/** Sitios de Jira Cloud que nombra el texto: la etiqueta que precede a `atlassian.net`. */
function sitiosDeJira(texto: string): string[] {
  return [...texto.matchAll(NOMBRE_DE_HOST)].flatMap(([host = '']) => {
    const etiquetas = host.toLowerCase().split('.');
    return etiquetas.flatMap((etiqueta, i) =>
      etiqueta === 'atlassian' && etiquetas[i + 1] === 'net' && i > 0
        ? [etiquetas[i - 1] ?? '']
        : [],
    );
  });
}
const RUTA_DE_USUARIO = /\b[A-Za-z]:[\\/]+Users[\\/]+([^\\/\s'"`<>*]+)/gi;

interface Patron {
  nombre: string;
  /** Devuelve lo hallado en el texto que no es un valor ficticio permitido. */
  buscar: (texto: string) => string[];
}

const simple = (nombre: string, expresion: RegExp): Patron => ({
  nombre,
  buscar: (texto) => [...texto.matchAll(new RegExp(expresion, 'gi'))].map((m) => m[0]),
});

export const PATRONES: Patron[] = [
  simple('dominio propio', /lucasdalmagro/),
  simple('cuenta de GitHub propia', /ldalmagro1/),
  {
    nombre: 'ruta de usuario de Windows',
    buscar: (texto) =>
      [...texto.matchAll(RUTA_DE_USUARIO)]
        .filter((m) => !USUARIOS_GENERICOS.has((m[1] ?? '').toLowerCase()))
        .map((m) => m[0]),
  },
  {
    nombre: 'sitio de Jira real',
    buscar: (texto) => sitiosDeJira(texto).filter((sitio) => !SITIOS_FICTICIOS.has(sitio)),
  },
  {
    nombre: 'correo real',
    buscar: (texto) =>
      [...texto.matchAll(CORREO)].filter((m) => !correoFicticio(m[1] ?? '')).map((m) => m[0]),
  },
];

/**
 * Lo que no se revisa, con su motivo: los documentos históricos y de decisiones cuentan lo que
 * pasó en la instalación original; los fixtures ya los controla ATAL-48; lo demás es local o
 * generado. Rutas relativas a la raíz, con `/`.
 */
export const EXCEPCIONES: readonly { prefijo: string; motivo: string }[] = [
  { prefijo: 'DECISIONES.md', motivo: 'documento histórico' },
  { prefijo: 'CLAUDE.md', motivo: 'guía del proyecto original' },
  { prefijo: 'docs/documentacion-proyecto/documentos-dinamicos/adr/', motivo: 'ADR históricos' },
  {
    prefijo: 'docs/documentacion-proyecto/documentos-dinamicos/registro-de-fixes.md',
    motivo: 'registro histórico',
  },
  {
    prefijo: 'docs/documentacion-proyecto/documentos-dinamicos/alcances-segunda-etapa.md',
    motivo: 'documento histórico',
  },
  {
    prefijo: 'docs/documentacion-proyecto/documentos-pre-desarrollo/',
    motivo: 'documentos previos',
  },
  { prefijo: 'packages/core/test/fixtures/', motivo: 'fixtures anonimizados (ATAL-48)' },
  { prefijo: 'package-lock.json', motivo: 'generado' },
  { prefijo: 'scripts/check-instance-values', motivo: 'este chequeo nombra lo que busca' },
  { prefijo: '.claude/', motivo: 'configuración local del agente' },
];

/** Carpetas que no se recorren: dependencias, generados y datos locales. */
const CARPETAS_OMITIDAS = new Set(['node_modules', '.git', 'coverage', 'data', 'operacion']);

export interface Hallazgo {
  archivo: string;
  patron: string;
  /** Lo hallado, tapado. */
  muestra: string;
}

const tapar = (valor: string) => `${valor.slice(0, 3)}…(${valor.length} caracteres)`;

function omitida(ruta: string, webDist: boolean): boolean {
  const partes = ruta.split('/');
  if (partes.some((parte) => CARPETAS_OMITIDAS.has(parte))) return true;
  // `dist` es código compilado (se revisa solo el de la web, lo que llega al navegador).
  if (partes.includes('dist') && !(webDist && ruta.startsWith('web/dist'))) return true;
  // El `.env` real de cada instalación es local; solo se revisa `.env.example`.
  if (/(^|\/)\.env(\.(?!example$).+)?$/.test(ruta)) return true;
  return EXCEPCIONES.some(({ prefijo }) => ruta.startsWith(prefijo));
}

const BINARIOS = /\.(woff2?|ttf|otf|eot|png|jpe?g|gif|webp|avif|ico)$/i;

/** Archivos de texto bajo `carpeta` que no están omitidos; poda las carpetas sin entrar. */
function recorrer(raiz: string, webDist: boolean, carpeta = raiz): string[] {
  return readdirSync(carpeta, { withFileTypes: true }).flatMap((entrada) => {
    const ruta = join(carpeta, entrada.name);
    const relativa = relative(raiz, ruta).replaceAll('\\', '/');
    if (entrada.isDirectory()) {
      return omitida(`${relativa}/`, webDist) ? [] : recorrer(raiz, webDist, ruta);
    }
    const revisable =
      entrada.isFile() && !BINARIOS.test(entrada.name) && !omitida(relativa, webDist);
    return revisable ? [ruta] : [];
  });
}

/**
 * Busca valores propios de una instalación en los archivos de texto de `raiz`. Con
 * `webDist: false` no mira la web compilada (depende de cómo se compiló en cada máquina).
 */
export function buscarValoresPropios(raiz: string, { webDist = true } = {}): Hallazgo[] {
  return recorrer(raiz, webDist).flatMap((ruta) => {
    const archivo = relative(raiz, ruta).replaceAll('\\', '/');
    const texto = readFileSync(ruta, 'utf8');
    return PATRONES.flatMap(({ nombre, buscar }) =>
      buscar(texto).map((valor) => ({ archivo, patron: nombre, muestra: tapar(valor) })),
    );
  });
}

if (import.meta.main) {
  const raiz = resolve(import.meta.dirname, '..');
  if (!existsSync(join(raiz, 'web', 'dist', 'index.html'))) {
    console.log('Aviso: no existe web/dist; solo se revisa el código y las guías.');
  }
  const hallazgos = buscarValoresPropios(raiz);
  if (hallazgos.length > 0) {
    console.error(
      'Hay valores propios de una instalación en el repositorio o en la web compilada:',
    );
    for (const { archivo, patron, muestra } of hallazgos) {
      console.error(`  ${archivo}: ${patron} (${muestra})`);
    }
    console.error(
      'Muévalos al .env (con su variable en el config.ts que corresponda) o elimínelos.',
    );
    process.exit(1);
  }
  console.log('Sin valores propios de una instalación.');
}
