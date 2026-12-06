import type { SecretName } from './names.js';

/** Dónde viven los secretos. Los nombres salen de `SECRET_NAMES`; cualquier otro se rechaza. */
export interface SecretStore {
  /** El valor, o `undefined` si no está. */
  get(name: string): string | undefined;
  set(name: string, value: string): void;
  /** `true` si existía. */
  delete(name: string): boolean;
  /** Solo nombres, nunca valores. */
  list(): SecretName[];
}
