import { z } from 'zod';

/** Un sitio de Atlassian al que la cuenta autorizada tiene acceso. */
export const JiraSite = z.object({ cloudId: z.string(), url: z.string(), name: z.string() });
export type JiraSite = z.infer<typeof JiraSite>;

/**
 * Respuesta de `GET /api/jira/connection` (ATAL-96). Nunca lleva tokens.
 * `needs_site`: la cuenta ve varios sitios y falta elegir; `needs_reconnect`: Atlassian rechazó
 * la conexión guardada.
 */
export const JiraConnection = z.object({
  /** Con qué se está leyendo Jira ahora. */
  mode: z.enum(['oauth', 'api_token', 'none']),
  status: z.enum(['connected', 'needs_reconnect', 'needs_site']).nullable(),
  /** El gateway tiene la app OAuth configurada: se puede ofrecer «Conectar con Jira». */
  oauthAvailable: z.boolean(),
  site: JiraSite.nullable(),
  /** Solo con `needs_site`. */
  sites: z.array(JiraSite),
  scopes: z.array(z.string()),
  /** Vencimiento del token de acceso, en ISO 8601; se renueva solo. */
  expiresAt: z.string().nullable(),
  /** Hay un repositorio con escritura habilitada y la conexión no tiene esos permisos. */
  writeScopesMissing: z.boolean(),
});
export type JiraConnection = z.infer<typeof JiraConnection>;

/** Body de `POST /api/jira/connection/site`. */
export const SelectJiraSiteBody = z.object({ cloudId: z.string().min(1).max(100) });
export type SelectJiraSiteBody = z.infer<typeof SelectJiraSiteBody>;

/** Respuesta de la ruta interna `GET /internal/jira/credentials` (solo servicios). */
export const JiraCredentialsResponse = z.object({
  accessToken: z.string(),
  apiBaseUrl: z.string(),
  siteUrl: z.string(),
  expiresAt: z.string(),
});
export type JiraCredentialsResponse = z.infer<typeof JiraCredentialsResponse>;
