import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import type { Dpapi } from './dpapi.js';
import { parseSecretName, SECRET_NAMES, SecretStoreError, type SecretName } from './names.js';
import type { SecretStore } from './store.js';

const FILE_NAME = 'secretos.json';

const fileSchema = z.object({
  version: z.literal(1),
  secrets: z.record(z.string(), z.string()),
});

/**
 * Carpeta del almacén de equipo de una instalación, fuera del clon:
 * `%ProgramData%\Atalaya\<identificador>`. La crea el administrador con permisos propios
 * (`tareas.ps1 secretos`): administradores y SYSTEM escriben; la cuenta del servicio solo lee.
 */
export function machineStoreDir(
  installation: string,
  env: NodeJS.ProcessEnv = process.env,
): string {
  return join(env['ProgramData'] ?? 'C:\\ProgramData', 'Atalaya', installation);
}

export interface MachineSecretStoreOptions {
  /** Carpeta del almacén (ver `machineStoreDir`). */
  dir: string;
  /** Ver `installationId`: ata cada valor a esta instalación como entropía adicional. */
  installation: string;
  dpapi: Dpapi;
  /** Para el respaldo con una variable de entorno. Sin él, no hay respaldo. */
  env?: NodeJS.ProcessEnv;
  /** Recibe avisos sin valores. */
  warn?: (message: string) => void;
}

/**
 * Backend `machine`: un archivo JSON con un valor cifrado con DPAPI de equipo por secreto. No usa
 * el Administrador de credenciales, que es de cada usuario y se pierde si se resetea la
 * contraseña de la cuenta del servicio (FIX-05). `list` solo lee los nombres del archivo.
 */
export function createMachineSecretStore(options: MachineSecretStoreOptions): SecretStore {
  const { dir, installation, dpapi, env, warn } = options;
  const file = join(dir, FILE_NAME);
  const entropy = (name: SecretName): Buffer => Buffer.from(`atalaya/${installation}/${name}`);

  const load = (): Record<string, string> => {
    let text: string;
    try {
      text = readFileSync(file, 'utf8');
    } catch (error) {
      // ENOTDIR: un componente de la ruta no es carpeta (Linux); tampoco hay archivo.
      const code = (error as NodeJS.ErrnoException).code;
      if (code === 'ENOENT' || code === 'ENOTDIR') return {};
      throw new SecretStoreError('No se pudo leer el almacén de secretos del equipo');
    }
    const parsed = fileSchema.safeParse(safeJson(text));
    if (!parsed.success)
      throw new SecretStoreError('El archivo del almacén de secretos no es válido');
    return parsed.data.secrets;
  };
  const save = (secrets: Record<string, string>): void => {
    try {
      mkdirSync(dir, { recursive: true });
      const temporary = join(dir, `${FILE_NAME}.tmp`);
      writeFileSync(temporary, JSON.stringify({ version: 1, secrets }, null, 2), 'utf8');
      renameSync(temporary, file);
    } catch {
      throw new SecretStoreError('No se pudo escribir el almacén de secretos del equipo');
    }
  };

  return {
    get(raw) {
      const name = parseSecretName(raw);
      const blob = load()[name];
      if (blob !== undefined) {
        return dpapi.unprotect(Buffer.from(blob, 'base64'), entropy(name)).toString('utf8');
      }
      const fallback = env?.[name];
      if (fallback === undefined || fallback.trim() === '') return undefined;
      warn?.(
        `${name} se lee de las variables de entorno y no del almacén de secretos: ` +
          'migre el valor con «npm run secretos:servicio -- -Operacion migrar»',
      );
      return fallback;
    },
    set(raw, value) {
      const name = parseSecretName(raw);
      if (typeof value !== 'string' || value.trim() === '') {
        throw new SecretStoreError(`El valor de ${name} no puede estar vacío`);
      }
      const blob = dpapi.protect(Buffer.from(value, 'utf8'), entropy(name));
      save({ ...load(), [name]: blob.toString('base64') });
    },
    delete(raw) {
      const name = parseSecretName(raw);
      const secrets = load();
      if (!(name in secrets)) return false;
      delete secrets[name];
      save(secrets);
      return true;
    },
    list() {
      const secrets = load();
      return SECRET_NAMES.filter((name) => name in secrets);
    },
  };
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}
