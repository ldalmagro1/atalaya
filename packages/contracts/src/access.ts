import { z } from 'zod';

/**
 * Publicación con Cloudflare Tunnel y Access (ADR-004). El dominio es de cada instalación
 * (`PUBLIC_HOSTNAME`); nada de esto es secreto.
 */
export const PUBLIC_HOSTNAME_PLACEHOLDER = '<su-dominio>';

/** Nombre de dominio en minúsculas, con al menos un punto (por ejemplo `atalaya.ejemplo.com`). */
export const publicHostnameSchema = z
  .string()
  .regex(
    /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/,
    'debe ser un dominio en minúsculas, por ejemplo atalaya.ejemplo.com',
  );

/** Origen (`https://<dominio>`) de la web publicada. */
export const publicOrigin = (hostname: string): string => `https://${hostname}`;

/** Ruta que atiende Cloudflare (no el gateway) para cerrar la sesión de Access. */
export const ACCESS_LOGOUT_PATH = '/cdn-cgi/access/logout';

/** Códigos de los 401 del gateway que significan «hay que volver a iniciar sesión». */
export const SESSION_ERROR_CODES = ['ACCESS_TOKEN_REQUIRED', 'ACCESS_TOKEN_INVALID'] as const;

/**
 * Alertas del control de acceso: `missing_oauth`, un pase del MCP llegó sin la marca que lo separa
 * de los de la web; `foreign_email`, un pase válido de un correo que no es el autorizado.
 */
export const accessAlertKindSchema = z.enum(['missing_oauth', 'foreign_email']);
export type AccessAlertKind = z.infer<typeof accessAlertKindSchema>;

export const accessAlertSchema = z.object({
  id: z.number().int().positive(),
  kind: accessAlertKindSchema,
  /** En `foreign_email`, el correo parcialmente oculto; si no, vacío. */
  detail: z.string(),
  route: z.string(),
  occurrences: z.number().int().positive(),
  firstSeenAt: z.string(),
  lastSeenAt: z.string(),
});
export type AccessAlert = z.infer<typeof accessAlertSchema>;

/** Respuesta de `GET /api/access/alerts` y de descartar una: las que siguen abiertas. */
export const accessAlertsResponseSchema = z.object({ alerts: z.array(accessAlertSchema) });
export type AccessAlertsResponse = z.infer<typeof accessAlertsResponseSchema>;
