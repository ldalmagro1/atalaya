import { execFileSync } from 'node:child_process';
import { rutaSistema } from './programas.ts';

/** SID de los niveles de integridad alto y de sistema de Windows. */
const NIVELES_ELEVADOS = ['S-1-16-12288', 'S-1-16-16384'];

export function nivelElevado(grupos: string): boolean {
  return NIVELES_ELEVADOS.some((sid) => grupos.includes(sid));
}

/** ¿Este proceso corre como administrador (o `root`)? */
export function esElevado(): boolean {
  if (process.platform !== 'win32') return process.getuid?.() === 0;
  return nivelElevado(
    execFileSync(rutaSistema('whoami.exe'), ['/groups', '/fo', 'csv', '/nh'], {
      encoding: 'utf8',
      windowsHide: true,
    }),
  );
}
