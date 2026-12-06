import { z } from 'zod';
import { createEnvSecretStore } from './env-store.js';
import { parseSecretName, SECRET_NAMES, SecretStoreError, type SecretName } from './names.js';
import { createPowerShellDpapi, type Dpapi } from './dpapi.js';
import { createMachineSecretStore, machineStoreDir } from './machine-store.js';
import { createOsSecretStore, installationId, type Keyring } from './os-store.js';
import type { SecretStore } from './store.js';

export const SECRETS_BACKENDS = ['env', 'os', 'machine'] as const;
export type SecretsBackend = (typeof SECRETS_BACKENDS)[number];

const backendSchema = z.preprocess(
  (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
  z.enum(SECRETS_BACKENDS, { error: 'debe ser env, os o machine' }).default('env'),
);

export interface SecretsOptions {
  /** Raíz del clon: identifica la instalación en el almacén. */
  root: string;
  env?: NodeJS.ProcessEnv;
  /** Recibe avisos sin valores. Por defecto, la salida de errores. */
  warn?: (message: string) => void;
  /** Para los tests: sin él se carga `@napi-rs/keyring`, solo si el backend es `os`. */
  keyring?: Keyring;
  /** Para los tests: sin él se usa DPAPI por PowerShell, solo si el backend es `machine`. */
  dpapi?: Dpapi;
  /** Para los tests: carpeta del backend `machine`. Por defecto, `machineStoreDir`. */
  machineDir?: string;
}

/** Backend elegido en el entorno (`env` si no hay o está vacío). */
export function readBackend(env: NodeJS.ProcessEnv = process.env): SecretsBackend {
  const backend = backendSchema.safeParse(env['SECRETS_BACKEND']);
  if (!backend.success) {
    throw new SecretStoreError(
      'Configuración inválida (SECRETS_BACKEND: debe ser env, os o machine)',
    );
  }
  return backend.data;
}

/** El almacén de equipo de esta instalación (lo usa también el comando `secretos`). */
export function createMachineStore(options: SecretsOptions): SecretStore {
  const env = options.env ?? process.env;
  const installation = installationId(options.root);
  return createMachineSecretStore({
    // La carpeta sale del ProgramData del proceso, aunque `env` sea otro (el comando pasa uno vacío).
    dir: options.machineDir ?? machineStoreDir(installation),
    installation,
    dpapi: options.dpapi ?? createPowerShellDpapi(),
    env,
    warn: options.warn ?? ((message) => console.warn(message)),
  });
}

/** Carga el módulo nativo solo cuando hace falta: con `env` ni se toca. */
export async function loadKeyring(): Promise<Keyring> {
  try {
    return (await import('@napi-rs/keyring')) as Keyring;
  } catch {
    throw new SecretStoreError('No se pudo cargar el módulo del almacén de credenciales');
  }
}

/** Elige el backend con `SECRETS_BACKEND` (`env` por defecto). */
export async function createSecretStore(options: SecretsOptions): Promise<SecretStore> {
  const env = options.env ?? process.env;
  const backend = readBackend(env);
  if (backend === 'env') return createEnvSecretStore(env);
  if (backend === 'machine') return createMachineStore(options);
  return createOsSecretStore({
    keyring: options.keyring ?? (await loadKeyring()),
    installation: installationId(options.root),
    env,
    warn: options.warn ?? ((message) => console.warn(message)),
  });
}

/**
 * Devuelve el entorno que se le pasa a `loadConfig` de un servicio: el del proceso, sin ningún
 * secreto salvo los `names` de ese servicio, que se leen del almacén. Así cada servicio ve solo
 * los suyos (ATAL-6) y `config.ts` sigue siendo síncrono.
 */
export async function resolveSecretEnv(
  names: readonly SecretName[],
  options: SecretsOptions,
): Promise<NodeJS.ProcessEnv> {
  const wanted = names.map((name) => parseSecretName(name));
  const store = await createSecretStore(options);
  const resolved: NodeJS.ProcessEnv = { ...(options.env ?? process.env) };
  for (const name of SECRET_NAMES) delete resolved[name];
  for (const name of wanted) {
    const value = store.get(name);
    if (value !== undefined) resolved[name] = value;
  }
  return resolved;
}
