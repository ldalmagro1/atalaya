import { existsSync, readFileSync, renameSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';

/** Ejecuta `git` en el clon y devuelve su salida; lanza si el comando falla. */
export type Git = (...args: string[]) => string;

const funciona = (git: Git, ...args: string[]): boolean => {
  try {
    git(...args);
    return true;
  } catch {
    return false;
  }
};

/**
 * Vuelve la rama actual a `commit`. Si `reset --keep` falla porque un corte (de luz, o el equipo
 * suspendido a mitad de escritura) dejó el índice o la referencia de la rama llenos de ceros, repara
 * el clon y lo deja exactamente en `commit`. Si el fallo es otro (por ejemplo, cambios locales que
 * se pisarían), lo relanza sin tocar nada.
 *
 * Reparar implica `reset --hard` y `clean`: el árbol es el de una actualización cortada y, con el
 * índice ilegible, no hay forma de distinguir lo que escribió la actualización de otra cosa. Es
 * seguro porque la actualización no arranca si el clon tiene cambios locales.
 */
export function volverAtras(
  git: Git,
  raiz: string,
  commit: string,
  avisar: (mensaje: string) => void,
): void {
  try {
    git('reset', '--keep', '--quiet', commit);
    return;
  } catch (error) {
    const rama = ramaActual(git, raiz);
    const refRota =
      rama !== null && !funciona(git, 'rev-parse', '--verify', '--quiet', `${rama}^{commit}`);
    // `ls-files` lee el índice entero: con la firma mala o truncado, falla.
    const indiceRoto = !funciona(git, 'ls-files', '--stage');
    if (!refRota && !indiceRoto) throw error;
    avisar('El repositorio quedó dañado por el corte: se lo repara antes de volver atrás.');
    if (!funciona(git, 'cat-file', '-e', `${commit}^{commit}`)) {
      throw new Error(`No se puede reparar: el commit ${commit.slice(0, 7)} no está en el clon.`, {
        cause: error,
      });
    }
    if (refRota) reescribirRama(git, raiz, rama, commit, avisar);
    if (indiceRoto) apartar(git, raiz, 'index', avisar);
  }
  git('reset', '--hard', '--quiet', commit);
  git('clean', '-fd', '--quiet');
}

/**
 * Nombre de la rama actual, leído del archivo `HEAD`: `git symbolic-ref` también falla cuando la
 * referencia de la rama está dañada, justo cuando hace falta.
 */
function ramaActual(git: Git, raiz: string): string | null {
  try {
    const contenido = readFileSync(rutaDeGit(git, raiz, 'HEAD'), 'utf8');
    return /^ref: refs\/heads\/(.+)\s*$/.exec(contenido)?.[1] ?? null;
  } catch {
    return null;
  }
}

function rutaDeGit(git: Git, raiz: string, ruta: string): string {
  return resolve(raiz, git('rev-parse', '--git-path', ruta));
}

/**
 * Guarda el archivo dañado en la raíz de `.git`, por si hace falta mirarlo, y deja el lugar libre.
 * No va junto al original: en `refs/heads/` sería una rama más.
 */
function apartar(git: Git, raiz: string, ruta: string, avisar: (mensaje: string) => void): void {
  const origen = rutaDeGit(git, raiz, ruta);
  if (!existsSync(origen)) return;
  const nombre = `${ruta.replaceAll('/', '-')}.danado`;
  const destino = join(resolve(raiz, git('rev-parse', '--git-dir')), nombre);
  rmSync(destino, { force: true });
  renameSync(origen, destino);
  avisar(`Se apartó «${ruta}» dañado como «${nombre}».`);
}

function reescribirRama(
  git: Git,
  raiz: string,
  rama: string,
  commit: string,
  avisar: (mensaje: string) => void,
): void {
  apartar(git, raiz, `refs/heads/${rama}`, avisar);
  git('update-ref', `refs/heads/${rama}`, commit);
}
