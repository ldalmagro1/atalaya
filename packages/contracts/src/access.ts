/** Publicación con Cloudflare Tunnel y Access (ADR-004). Nada de esto es secreto. */
export const PUBLIC_HOSTNAME = 'atalaya.lucasdalmagro.com';
export const PUBLIC_ORIGIN = `https://${PUBLIC_HOSTNAME}`;

/** Ruta que atiende Cloudflare (no el gateway) para cerrar la sesión de Access. */
export const ACCESS_LOGOUT_PATH = '/cdn-cgi/access/logout';

/** Códigos de los 401 del gateway que significan «hay que volver a iniciar sesión». */
export const SESSION_ERROR_CODES = ['ACCESS_TOKEN_REQUIRED', 'ACCESS_TOKEN_INVALID'] as const;
