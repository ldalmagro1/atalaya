import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createMachineSecretStore,
  createMachineStore,
  createPowerShellDpapi,
  createSecretStore,
  machineStoreDir,
  powershellPath,
  readBackend,
  resolveSecretEnv,
  SecretStoreError,
  type Dpapi,
  type PowerShellRunner,
} from '../index.js';

const SENTINEL = 'centinela-del-equipo-0123456789abcdef0123';

/** DPAPI de mentira: reversible, no cifra, y exige la misma entropía para descifrar. */
const fakeDpapi: Dpapi = {
  protect: (data, entropy) =>
    Buffer.from(JSON.stringify({ d: data.toString('base64'), e: entropy.toString('base64') })),
  unprotect: (blob, entropy) => {
    const parsed = JSON.parse(blob.toString()) as { d: string; e: string };
    if (parsed.e !== entropy.toString('base64')) throw new Error('entropía distinta');
    return Buffer.from(parsed.d, 'base64');
  },
};

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'atalaya-machine-'));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

const store = (options: { env?: NodeJS.ProcessEnv; warn?: (m: string) => void } = {}) =>
  createMachineSecretStore({ dir, installation: 'abc', dpapi: fakeDpapi, ...options });

describe('backend machine', () => {
  it('guarda cifrado, lee, lista y borra', () => {
    const secrets = store();
    expect(secrets.list()).toEqual([]);
    expect(secrets.get('GITHUB_TOKEN')).toBeUndefined();
    secrets.set('GITHUB_TOKEN', SENTINEL);
    secrets.set('INTERNAL_TOKEN', 'otro-valor-interno');
    expect(secrets.get('GITHUB_TOKEN')).toBe(SENTINEL);
    expect(secrets.list()).toEqual(['GITHUB_TOKEN', 'INTERNAL_TOKEN']);
    // El valor no está en claro en el archivo ni sobran archivos temporales.
    expect(readFileSync(join(dir, 'secretos.json'), 'utf8')).not.toContain(SENTINEL);
    expect(readdirSync(dir)).toEqual(['secretos.json']);
    expect(secrets.delete('GITHUB_TOKEN')).toBe(true);
    expect(secrets.delete('GITHUB_TOKEN')).toBe(false);
    expect(secrets.list()).toEqual(['INTERNAL_TOKEN']);
  });

  it('crea la carpeta si falta y no mezcla instalaciones', () => {
    const nested = join(dir, 'a', 'b');
    const a = createMachineSecretStore({ dir: nested, installation: 'uno', dpapi: fakeDpapi });
    a.set('GITHUB_TOKEN', SENTINEL);
    const b = createMachineSecretStore({ dir: nested, installation: 'dos', dpapi: fakeDpapi });
    expect(() => b.get('GITHUB_TOKEN')).toThrow(/entropía/);
  });

  it('rechaza nombres ajenos y valores vacíos', () => {
    const secrets = store();
    expect(() => secrets.get('PATH')).toThrow(SecretStoreError);
    expect(() => secrets.set('PATH', 'x')).toThrow(SecretStoreError);
    expect(() => secrets.delete('PATH')).toThrow(SecretStoreError);
    expect(() => secrets.set('GITHUB_TOKEN', '  ')).toThrow(/vacío/);
  });

  it('usa el entorno si falta en el almacén y avisa sin el valor', () => {
    const warn = vi.fn();
    const secrets = store({ env: { GITHUB_TOKEN: SENTINEL, JIRA_API_TOKEN: ' ' }, warn });
    expect(secrets.get('GITHUB_TOKEN')).toBe(SENTINEL);
    expect(secrets.get('JIRA_API_TOKEN')).toBeUndefined();
    expect(secrets.get('INTERNAL_TOKEN')).toBeUndefined();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0]![0]).toContain('GITHUB_TOKEN');
    expect(warn.mock.calls[0]![0]).not.toContain(SENTINEL);
    // Sin función de aviso también funciona.
    expect(store({ env: { GITHUB_TOKEN: 'x' } }).get('GITHUB_TOKEN')).toBe('x');
  });

  it('un archivo dañado o ilegible da un error claro sin su contenido', () => {
    for (const content of ['no es json ' + SENTINEL, '{"version":2,"secrets":{}}', '[]']) {
      writeFileSync(join(dir, 'secretos.json'), content);
      let message = '';
      try {
        store().list();
      } catch (error) {
        message = (error as Error).message;
      }
      expect(message).toMatch(/no es válido/);
      expect(message).not.toContain(SENTINEL);
    }
    rmSync(join(dir, 'secretos.json'));
    mkdirSync(join(dir, 'secretos.json'));
    expect(() => store().list()).toThrow(/No se pudo leer/);
  });

  it('un fallo al escribir da un error claro', () => {
    const archivo = join(dir, 'archivo');
    writeFileSync(archivo, 'x');
    const secrets = createMachineSecretStore({
      dir: join(archivo, 'adentro'),
      installation: 'abc',
      dpapi: fakeDpapi,
    });
    expect(() => secrets.set('GITHUB_TOKEN', 'x')).toThrow(/No se pudo escribir/);
  });
});

describe('DPAPI por PowerShell', () => {
  it('manda los datos por la entrada y no en el script, y devuelve lo que responde', () => {
    const run = vi.fn<PowerShellRunner>(() => 'cmVzcHVlc3Rh\r\n');
    const dpapi = createPowerShellDpapi(run);
    const out = dpapi.protect(Buffer.from(SENTINEL), Buffer.from('entropia'));
    expect(out.toString()).toBe('respuesta');
    const [script, input] = run.mock.calls[0]!;
    expect(script).toContain('Protect(');
    expect(script).toContain('LocalMachine');
    expect(script).not.toContain(SENTINEL);
    expect(input).toBe(
      `${Buffer.from(SENTINEL).toString('base64')}\n${Buffer.from('entropia').toString('base64')}\n`,
    );
    dpapi.unprotect(Buffer.from('x'), Buffer.from('y'));
    expect(run.mock.calls[1]![0]).toContain('Unprotect(');
  });

  it('no reenvía el mensaje de error de PowerShell', () => {
    const dpapi = createPowerShellDpapi(() => {
      throw new Error(`salida con ${SENTINEL}`);
    });
    for (const attempt of [
      () => dpapi.protect(Buffer.from('a'), Buffer.from('b')),
      () => dpapi.unprotect(Buffer.from('a'), Buffer.from('b')),
    ]) {
      let message = '';
      try {
        attempt();
      } catch (error) {
        expect(error).toBeInstanceOf(SecretStoreError);
        message = (error as Error).message;
      }
      expect(message).toMatch(/DPAPI/);
      expect(message).not.toContain(SENTINEL);
    }
  });

  it('deja pasar un error propio del almacén', () => {
    const dpapi = createPowerShellDpapi(() => {
      throw new SecretStoreError('propio');
    });
    expect(() => dpapi.protect(Buffer.from('a'), Buffer.from('b'))).toThrow('propio');
  });

  it('usa el PowerShell del sistema por ruta completa', () => {
    expect(powershellPath({ SystemRoot: 'D:\\Win' }).replaceAll('\\', '/')).toBe(
      'D:/Win/System32/WindowsPowerShell/v1.0/powershell.exe',
    );
    expect(powershellPath({}).replaceAll('\\', '/')).toMatch(/^C:\/Windows\/System32/);
  });

  it.skipIf(process.platform === 'win32')('fuera de Windows el runner real falla claro', () => {
    expect(() => createPowerShellDpapi().protect(Buffer.from('a'), Buffer.from('b'))).toThrow(
      /DPAPI|Windows/,
    );
  });

  it.skipIf(process.platform !== 'win32')(
    'en Windows cifra de verdad con el ámbito de equipo y descifra',
    () => {
      const dpapi = createPowerShellDpapi();
      const blob = dpapi.protect(Buffer.from(SENTINEL), Buffer.from('entropia'));
      expect(blob.length).toBeGreaterThan(SENTINEL.length);
      expect(blob.toString('utf8')).not.toContain(SENTINEL);
      expect(dpapi.unprotect(blob, Buffer.from('entropia')).toString()).toBe(SENTINEL);
      expect(() => dpapi.unprotect(blob, Buffer.from('otra'))).toThrow(/DPAPI/);
    },
    60_000,
  );
});

describe('selección del backend machine', () => {
  it('machineStoreDir cuelga de ProgramData', () => {
    expect(machineStoreDir('abc', { ProgramData: 'D:\\PD' }).replaceAll('\\', '/')).toBe(
      'D:/PD/Atalaya/abc',
    );
    expect(machineStoreDir('abc', {}).replaceAll('\\', '/')).toBe('C:/ProgramData/Atalaya/abc');
  });

  it('readBackend acepta env, os y machine, y rechaza otro valor sin repetirlo', () => {
    expect(readBackend({})).toBe('env');
    expect(readBackend({ SECRETS_BACKEND: ' ' })).toBe('env');
    expect(readBackend({ SECRETS_BACKEND: 'os' })).toBe('os');
    expect(readBackend({ SECRETS_BACKEND: 'machine' })).toBe('machine');
    let message = '';
    try {
      readBackend({ SECRETS_BACKEND: SENTINEL });
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toBe('Configuración inválida (SECRETS_BACKEND: debe ser env, os o machine)');
  });

  it('cada servicio recibe solo sus secretos del almacén de equipo', async () => {
    const env = { SECRETS_BACKEND: 'machine', GITHUB_TOKEN: 'del-entorno', PORT_X: '1' };
    const options = { root: 'C:/a', env, dpapi: fakeDpapi, machineDir: dir };
    const seed = await createSecretStore({ ...options, warn: () => {} });
    seed.set('GITHUB_TOKEN', 'gh-equipo');
    seed.set('INTERNAL_TOKEN', 'interno-equipo');
    seed.set('JIRA_API_TOKEN', 'jira-equipo');
    const resolved = await resolveSecretEnv(['INTERNAL_TOKEN', 'GITHUB_TOKEN'], options);
    expect(resolved['GITHUB_TOKEN']).toBe('gh-equipo');
    expect(resolved['INTERNAL_TOKEN']).toBe('interno-equipo');
    expect(resolved).not.toHaveProperty('JIRA_API_TOKEN');
    expect(resolved['PORT_X']).toBe('1');
  });

  it('createMachineStore avisa por la consola si no se da un aviso propio', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const secrets = createMachineStore({
        root: 'C:/a',
        env: { GITHUB_TOKEN: SENTINEL },
        dpapi: fakeDpapi,
        machineDir: dir,
      });
      secrets.get('GITHUB_TOKEN');
      expect(warn).toHaveBeenCalledTimes(1);
      expect(String(warn.mock.calls[0]![0])).not.toContain(SENTINEL);
    } finally {
      warn.mockRestore();
    }
  });

  it('createMachineStore usa DPAPI por PowerShell y la carpeta de equipo por defecto', () => {
    // Solo lee, y la carpeta de esta instalación de prueba no existe: no se escribe nada.
    const secrets = createMachineStore({ root: join(dir, 'no-existe-clon'), env: {} });
    expect(secrets.get('GITHUB_TOKEN')).toBeUndefined();
  });
});
