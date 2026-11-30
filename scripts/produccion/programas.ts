import { existsSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Git por ruta completa: buscarlo en el PATH ejecutaría el primer `git` que aparezca, y bastaría
 * una carpeta del PATH escribible por otra cuenta para plantar uno.
 */
export function rutaGit(): string {
  const ruta =
    process.platform === 'win32'
      ? join(process.env['ProgramFiles'] ?? 'C:\\Program Files', 'Git', 'cmd', 'git.exe')
      : '/usr/bin/git';
  if (!existsSync(ruta)) throw new Error(`No está Git en ${ruta}: instálalo para todo el equipo.`);
  return ruta;
}

/** Programa de Windows por ruta completa (`System32`), tampoco buscado en el PATH. */
export function rutaSistema(...partes: string[]): string {
  return join(process.env['SystemRoot'] ?? 'C:\\Windows', 'System32', ...partes);
}
