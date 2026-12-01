import type { IncomingHttpHeaders } from 'node:http';
import type { FastifyInstance } from 'fastify';
import { createRemoteJWKSet, errors, jwtVerify, type JWTVerifyGetKey } from 'jose';
import { PUBLIC_HOSTNAME, PUBLIC_ORIGIN } from '@atalaya/contracts';
import { AppError } from '@atalaya/core';

/** Cabecera con el JWT que Cloudflare Access agrega a cada pedido que deja pasar. */
export const ACCESS_JWT_HEADER = 'cf-access-jwt-assertion';

/** Valores de `Host` con los que llega un pedido por el dominio publicado. */
export const PUBLIC_HOSTS: readonly string[] = [PUBLIC_HOSTNAME, `${PUBLIC_HOSTNAME}:443`];

/** Rutas que no se ofrecen por el dominio publicado: la API interna y el MCP, que es local. */
const LOCAL_ONLY_ROUTES = ['/internal/', '/api/mcp/'];

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

export interface AccessConfig {
  /** `<equipo>.cloudflareaccess.com`. */
  readonly teamDomain: string;
  /** Etiqueta AUD de la aplicación de Access. */
  readonly audience: string;
}

/** Resuelve si un JWT es válido; si no, lanza el `AppError` que corresponde. */
export type AccessVerifier = (token: string) => Promise<void>;

export const accessIssuer = (teamDomain: string): string => `https://${teamDomain}`;

export const accessCertsUrl = (teamDomain: string): URL =>
  new URL('/cdn-cgi/access/certs', accessIssuer(teamDomain));

/** Fallas al conseguir las claves: el token puede ser bueno, así que no es un 401. */
function isKeyFailure(error: unknown): boolean {
  if (!(error instanceof errors.JOSEError)) return true;
  return (
    error instanceof errors.JWKSTimeout ||
    error instanceof errors.JWKSInvalid ||
    error.code === 'ERR_JOSE_GENERIC'
  );
}

/**
 * Valida firma (RS256), `iss`, `aud` y `exp`. Las claves se descargan del equipo y quedan en
 * memoria; `jose` las vuelve a pedir cuando aparece un `kid` nuevo. `keys` es para los tests.
 */
export function createAccessVerifier(
  { teamDomain, audience }: AccessConfig,
  keys: JWTVerifyGetKey = createRemoteJWKSet(accessCertsUrl(teamDomain)),
): AccessVerifier {
  return async (token) => {
    try {
      await jwtVerify(token, keys, {
        algorithms: ['RS256'],
        issuer: accessIssuer(teamDomain),
        audience,
        requiredClaims: ['exp'],
      });
    } catch (error) {
      if (isKeyFailure(error)) {
        throw new AppError(
          'ACCESS_KEYS_UNAVAILABLE',
          'No se pudieron obtener las claves de Cloudflare Access.',
          503,
        );
      }
      throw new AppError('ACCESS_TOKEN_INVALID', 'La sesión de Access no es válida o venció.', 401);
    }
  };
}

/**
 * Un pedido es público si llega con el `Host` del dominio o con cualquier cabecera de Cloudflare:
 * así un túnel que reescriba `Host` no saltea el control. Los clientes locales no envían ninguna.
 */
export function isPublicRequest(headers: IncomingHttpHeaders): boolean {
  if (PUBLIC_HOSTS.includes(headers.host?.toLowerCase() ?? '')) return true;
  return Object.keys(headers).some((name) => name.startsWith('cf-'));
}

/**
 * Controles de los pedidos públicos; los locales pasan sin cambios. Sin `verify` (Access sin
 * configurar) no se acepta ninguno.
 */
export function registerAccessGuard(app: FastifyInstance, verify: AccessVerifier | null): void {
  app.addHook('onRequest', async (request) => {
    if (!isPublicRequest(request.headers)) return;
    if (!verify) {
      throw new AppError('ACCESS_NOT_CONFIGURED', 'El acceso público no está configurado.', 403);
    }

    const token = request.headers[ACCESS_JWT_HEADER];
    if (typeof token !== 'string' || token === '') {
      throw new AppError('ACCESS_TOKEN_REQUIRED', 'Falta iniciar sesión con Access.', 401);
    }
    await verify(token);

    // Se mira la ruta que eligió el enrutador, no la URL: así no se esquiva con `%xx`.
    const route = request.routeOptions.url ?? '';
    if (LOCAL_ONLY_ROUTES.some((prefix) => route.startsWith(prefix))) {
      throw new AppError('NOT_FOUND', 'Ruta inexistente.', 404);
    }

    // La cookie de Access viaja sola: otro sitio no puede usarla para pedir cambios.
    const { origin } = request.headers;
    if (!SAFE_METHODS.has(request.method) && origin !== undefined && origin !== PUBLIC_ORIGIN) {
      throw new AppError('ORIGIN_NOT_ALLOWED', 'Origen no permitido.', 403);
    }
  });
}
