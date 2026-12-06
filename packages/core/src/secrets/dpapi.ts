import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { SecretStoreError } from './names.js';

/**
 * DPAPI con ámbito de equipo (`LocalMachine`): el cifrado no depende de la contraseña de ninguna
 * cuenta, así que resetearla (como hacen `instalar` y `comprobar`) no vuelve ilegible lo guardado.
 * Quien puede descifrar es cualquier proceso de este equipo: el control de acceso es el de la
 * carpeta donde está el archivo. En otro equipo el valor no se descifra.
 */
export interface Dpapi {
  protect(data: Buffer, entropy: Buffer): Buffer;
  unprotect(blob: Buffer, entropy: Buffer): Buffer;
}

/** Corre un script de PowerShell con `input` por la entrada estándar y devuelve su salida. */
export type PowerShellRunner = (script: string, input: string) => string;

// Los datos y la entropía llegan en base64, uno por línea, por la entrada estándar: nada de esto
// pasa por la línea de comandos, que otros procesos pueden leer.
const PREAMBLE =
  "$ErrorActionPreference='Stop';Add-Type -AssemblyName System.Security;" +
  '$l=[Console]::In.ReadToEnd().Split([char]10);' +
  '$d=[Convert]::FromBase64String($l[0].Trim());$e=[Convert]::FromBase64String($l[1].Trim());' +
  '$s=[Security.Cryptography.DataProtectionScope]::LocalMachine;';
const PROTECT = `${PREAMBLE}[Console]::Out.Write([Convert]::ToBase64String([Security.Cryptography.ProtectedData]::Protect($d,$e,$s)))`;
const UNPROTECT = `${PREAMBLE}[Console]::Out.Write([Convert]::ToBase64String([Security.Cryptography.ProtectedData]::Unprotect($d,$e,$s)))`;

/** PowerShell del sistema por ruta completa: no se busca en el PATH. */
export function powershellPath(env: NodeJS.ProcessEnv = process.env): string {
  return join(
    env['SystemRoot'] ?? 'C:\\Windows',
    'System32',
    'WindowsPowerShell',
    'v1.0',
    'powershell.exe',
  );
}

const systemRunner: PowerShellRunner = (script, input) => {
  if (process.platform !== 'win32') {
    throw new SecretStoreError('El almacén de equipo (DPAPI) solo existe en Windows');
  }
  return execFileSync(powershellPath(), ['-NoProfile', '-NonInteractive', '-Command', script], {
    input,
    encoding: 'utf8',
    windowsHide: true,
    timeout: 30_000,
    stdio: ['pipe', 'pipe', 'pipe'],
  });
};

export function createPowerShellDpapi(run: PowerShellRunner = systemRunner): Dpapi {
  // Los errores de PowerShell no se reenvían: su salida podría llevar el dato que se estaba
  // procesando.
  const transform = (script: string, data: Buffer, entropy: Buffer, action: string): Buffer => {
    try {
      const output = run(script, `${data.toString('base64')}\n${entropy.toString('base64')}\n`);
      return Buffer.from(output.trim(), 'base64');
    } catch (error) {
      if (error instanceof SecretStoreError) throw error;
      throw new SecretStoreError(`No se pudo ${action} el valor con DPAPI`);
    }
  };
  return {
    protect: (data, entropy) => transform(PROTECT, data, entropy, 'proteger'),
    unprotect: (blob, entropy) => transform(UNPROTECT, blob, entropy, 'descifrar'),
  };
}
