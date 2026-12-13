import { matchesGlob } from 'node:path/posix';

/**
 * ¿La ruta (o el nombre de rama) cumple alguno de los globs? Usa `path.matchesGlob` de Node, sin
 * dependencias. `**` también cubre cero carpetas, así que `**\/tests/**` toma `tests/a.py`.
 */
export function matchesAny(path: string, globs: readonly string[]): boolean {
  return globs.some((glob) => matchesGlob(path, glob));
}
