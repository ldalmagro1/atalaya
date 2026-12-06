import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { parseSecretName, SECRET_NAMES, SecretStoreError, type SecretName } from './names.js';
import type { SecretStore } from './store.js';

/** Lo que usamos de una entrada del almacén del sistema (`Entry` de `@napi-rs/keyring`). */
export interface KeyringEntry {
  getPassword(): string | null;
  setPassword(password: string): void;
  deleteCredential(): boolean;
}

/** Lo que usamos del módulo `@napi-rs/keyring`; los tests pasan un doble. */
export interface Keyring {
  Entry: new (service: string, username: string) => KeyringEntry;
}

/**
 * Identifica la instalación a partir de la ruta de su clon, para que dos instalaciones en el mismo
 * equipo no se pisen. En Windows las rutas no distinguen mayúsculas.
 */
export function installationId(root: string): string {
  const normalized = resolve(root).replaceAll('\\', '/').toLowerCase();
  return createHash('sha256').update(normalized).digest('hex').slice(0, 12);
}

export interface OsSecretStoreOptions {
  keyring: Keyring;
  /** Ver `installationId`. */
  installation: string;
  /** Para el respaldo con una variable de entorno. Sin él, no hay respaldo. */
  env?: NodeJS.ProcessEnv;
  /** Recibe avisos sin valores. */
  warn?: (message: string) => void;
}

/**
 * Backend `os`: Windows Credential Manager. Las entradas se llaman `atalaya/<instalación>`
 * (servicio) y el nombre del secreto (usuario). El almacén es del usuario de Windows que corre el
 * proceso: la cuenta del servicio lee el suyo, no el de quien lo configura.
 */
export function createOsSecretStore(options: OsSecretStoreOptions): SecretStore {
  const { keyring, installation, env, warn } = options;
  const service = `atalaya/${installation}`;
  const entry = (name: SecretName): KeyringEntry => new keyring.Entry(service, name);
  // Los errores del módulo nativo no se reenvían: nombran la operación y el secreto, nada más.
  const attempt = <T>(action: string, name: SecretName, run: () => T): T => {
    try {
      return run();
    } catch {
      throw new SecretStoreError(`No se pudo ${action} ${name} en el almacén de credenciales`);
    }
  };
  const stored = (name: SecretName): string | undefined =>
    attempt('leer', name, () => entry(name).getPassword()) ?? undefined;

  return {
    get(raw) {
      const name = parseSecretName(raw);
      const value = stored(name);
      if (value !== undefined) return value;
      const fallback = env?.[name];
      if (fallback === undefined || fallback.trim() === '') return undefined;
      warn?.(
        `${name} se lee de las variables de entorno y no del almacén de credenciales: ` +
          'migre el valor con «npm run secretos -- migrar»',
      );
      return fallback;
    },
    set(raw, value) {
      const name = parseSecretName(raw);
      if (typeof value !== 'string' || value.trim() === '') {
        throw new SecretStoreError(`El valor de ${name} no puede estar vacío`);
      }
      attempt('guardar', name, () => entry(name).setPassword(value));
    },
    delete(raw) {
      const name = parseSecretName(raw);
      return attempt('borrar', name, () => entry(name).deleteCredential());
    },
    list() {
      return SECRET_NAMES.filter((name) => stored(name) !== undefined);
    },
  };
}
