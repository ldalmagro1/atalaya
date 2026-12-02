/**
 * Job «Convenciones»: título, rama, plantilla y commits de un pull request. Todo lo que revisa lo
 * controla quien abre el PR: llega por variables de entorno y nunca se interpreta.
 */
import { execFileSync } from 'node:child_process';

export interface PullRequest {
  titulo: string;
  rama: string;
  cuerpo: string;
  autor: string;
  /** Mensajes completos de los commits del PR, sin los merges. */
  commits: string[];
}

/** Autores exentos (ATAL-36). */
const EXENTOS = ['dependabot[bot]'];

/** Encabezados de `.github/PULL_REQUEST_TEMPLATE.md`. */
export const SECCIONES = [
  'Historia',
  'Servicio o paquete afectado',
  'Resumen',
  'Criterios de aceptación',
  'Checklist',
  'Notas de decisiones',
];

/** Una historia (`ATAL-N`) o un fix sin historia (`FIX-NN`). */
const TITULO = /^((?:ATAL|FIX)-\d+): .+/;
const RAMA = /^(?:(ATAL-\d+)|fix-(\d+))-[a-z0-9-]+$/;

export function esExento(autor: string): boolean {
  return EXENTOS.includes(autor);
}

/** Texto de cada sección `## …`, sin los comentarios HTML de la plantilla. */
function secciones(cuerpo: string): Map<string, string> {
  const resultado = new Map<string, string>();
  let actual: string | null = null;
  for (const linea of cuerpo.replace(/<!--[\s\S]*?(-->|$)/g, '').split(/\r?\n/)) {
    const encabezado = /^##\s+(.+?)\s*$/.exec(linea);
    if (encabezado) {
      actual = encabezado[1]!;
      resultado.set(actual, '');
    } else if (actual !== null) {
      resultado.set(actual, `${resultado.get(actual)}${linea}\n`);
    }
  }
  return resultado;
}

/** Reglas que el PR no cumple, cada una con cómo corregirla. */
export function revisarPullRequest(pr: PullRequest): string[] {
  if (esExento(pr.autor)) return [];
  const problemas: string[] = [];

  const titulo = TITULO.exec(pr.titulo);
  if (!titulo) {
    problemas.push(
      'El título no cumple «ATAL-N: mensaje» ni «FIX-NN: mensaje». Edítalo, por ejemplo ' +
        '«ATAL-12: sumar la vista».',
    );
  }
  const rama = RAMA.exec(pr.rama);
  if (!rama) {
    problemas.push(
      'La rama no cumple «ATAL-N-descripcion» ni «fix-NN-descripcion» (minúsculas, números y ' +
        'guiones). ' +
        'Renómbrala con «git branch -m» y abre el PR desde la rama nueva.',
    );
  }
  const deLaRama = rama && (rama[1] ?? `FIX-${rama[2]}`);
  if (titulo && deLaRama && titulo[1] !== deLaRama) {
    problemas.push(
      `El título es de ${titulo[1]} y la rama de ${deLaRama}. Usa la misma historia o fix en ambos.`,
    );
  }

  const cuerpo = secciones(pr.cuerpo);
  const faltan = SECCIONES.filter((seccion) => !cuerpo.has(seccion));
  if (faltan.length > 0) {
    problemas.push(
      `Faltan secciones en la descripción: ${faltan.join(', ')}. ` +
        'Copia la estructura de .github/PULL_REQUEST_TEMPLATE.md.',
    );
  }
  const historia = cuerpo.get('Historia');
  if (historia !== undefined && (historia.trim() === '' || historia.includes('ATAL-N'))) {
    problemas.push(
      'La sección «Historia» está sin completar: reemplaza «ATAL-N» por la historia o el fix.',
    );
  }
  if (cuerpo.get('Resumen')?.trim() === '') {
    problemas.push('La sección «Resumen» está vacía: explica qué cambia y por qué.');
  }

  for (const mensaje of pr.commits) {
    const asunto = mensaje.split(/\r?\n/)[0]!;
    // `JSON.stringify` deja el texto ajeno en una sola línea: no puede dar órdenes al runner.
    const citado = JSON.stringify(asunto);
    if (!TITULO.test(asunto)) {
      problemas.push(
        `El commit ${citado} no empieza con «ATAL-N: » ni «FIX-NN: ». Corrige su mensaje (rebase) y vuelve a subir.`,
      );
    }
    if (/^\s*co-authored-by:/im.test(mensaje)) {
      problemas.push(
        `El commit ${citado} lleva «Co-Authored-By». Quita la línea (rebase) y vuelve a subir.`,
      );
    }
  }
  return problemas;
}

/** Commits de `base..head` sin los merges. Los dos extremos deben ser hashes completos. */
function leerCommits(base: string, head: string): string[] {
  for (const hash of [base, head]) {
    if (!/^[0-9a-f]{40,64}$/.test(hash)) throw new Error('PR_BASE y PR_HEAD deben ser hashes.');
  }
  const salida = execFileSync(
    'git',
    ['log', '--no-merges', '-z', '--format=%B', `${base}..${head}`, '--'],
    { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 },
  );
  return salida.split('\0').filter((mensaje) => mensaje !== '');
}

function main(env: NodeJS.ProcessEnv): void {
  const leer = (nombre: string) => {
    const valor = env[nombre];
    if (valor === undefined) throw new Error(`Falta la variable ${nombre}.`);
    return valor;
  };
  const autor = leer('PR_AUTHOR');
  if (esExento(autor)) {
    console.log('PR de Dependabot: exento de las convenciones.');
    return;
  }
  const problemas = revisarPullRequest({
    autor,
    titulo: leer('PR_TITLE'),
    rama: leer('PR_BRANCH'),
    // Un PR sin descripción llega vacío.
    cuerpo: env.PR_BODY ?? '',
    commits: leerCommits(leer('PR_BASE'), leer('PR_HEAD')),
  });
  for (const problema of problemas) console.error(`- ${problema}`);
  if (problemas.length > 0) process.exit(1);
  console.log('El pull request cumple las convenciones.');
}

if (import.meta.main) main(process.env);
