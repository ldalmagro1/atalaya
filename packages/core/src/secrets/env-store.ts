import { parseSecretName, SECRET_NAMES, SecretStoreError, type SecretName } from './names.js';
import type { SecretStore } from './store.js';

/** Backend `env` (por defecto, CI y tests): lee de las variables de entorno, como hasta ahora. */
export function createEnvSecretStore(env: NodeJS.ProcessEnv = process.env): SecretStore {
  const get = (name: string): string | undefined => {
    const value = env[parseSecretName(name)];
    return value !== undefined && value.trim() !== '' ? value : undefined;
  };
  const readOnly = (): never => {
    throw new SecretStoreError(
      'El backend env es de solo lectura: edite el .env o use SECRETS_BACKEND=os',
    );
  };
  return {
    get,
    set: readOnly,
    delete: readOnly,
    list: (): SecretName[] => SECRET_NAMES.filter((name) => get(name) !== undefined),
  };
}
