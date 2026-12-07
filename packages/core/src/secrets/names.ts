import { z } from 'zod';

/**
 * Lista cerrada de secretos de la plataforma (ATAL-94): ningún otro nombre llega al almacén. Los
 * datos que no son secretos (`JIRA_BASE_URL`, `JIRA_EMAIL`, `ACCESS_*`) siguen en el `.env`. Los
 * tokens OAuth de Jira no están aquí porque cambian en cada uso (ATAL-96).
 * `scripts/windows/tareas.ps1` repite la lista.
 */
export const SECRET_NAMES = [
  'GITHUB_TOKEN',
  'JIRA_API_TOKEN',
  'INTERNAL_TOKEN',
  'JIRA_OAUTH_CLIENT_SECRET',
] as const;

export type SecretName = (typeof SECRET_NAMES)[number];

/** Error del almacén de secretos. Su mensaje nunca lleva el valor de un secreto. */
export class SecretStoreError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SecretStoreError';
  }
}

const secretNameSchema = z.enum(SECRET_NAMES);

/**
 * Valida un nombre contra la lista cerrada. El mensaje no repite lo recibido: por error se puede
 * pasar un valor donde va el nombre, y no debe terminar en un log ni en la consola.
 */
export function parseSecretName(value: unknown): SecretName {
  const result = secretNameSchema.safeParse(value);
  if (!result.success) {
    throw new SecretStoreError(`Nombre de secreto no válido: debe ser ${SECRET_NAMES.join(', ')}`);
  }
  return result.data;
}
