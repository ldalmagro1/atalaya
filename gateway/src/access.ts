import type { IncomingHttpHeaders } from 'node:http';
import rateLimit from '@fastify/rate-limit';
import type { FastifyInstance } from 'fastify';
import { createRemoteJWKSet, errors, jwtVerify, type JWTVerifyGetKey } from 'jose';
import { MCP_HTTP_PATH, publicOrigin } from '@atalaya/contracts';
import { AppError } from '@atalaya/core';
import { maskEmail, type AccessAlertStore } from './access-alerts.js';

/** Cabecera con el JWT que Cloudflare Access agrega a cada pedido que deja pasar. */
export const ACCESS_JWT_HEADER = 'cf-access-jwt-assertion';

/** Valores de `Host` con los que llega un pedido por el dominio publicado. */
export const publicHosts = (hostname: string): string[] => [hostname, `${hostname}:443`];

/** Rutas que no se ofrecen por el dominio publicado: la API interna y la del MCP por stdio. */
const LOCAL_ONLY_ROUTES = ['/internal/', '/api/mcp/'];

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/** Pedidos públicos aceptados por minuto, entre todos: por el túnel llegan desde la misma IP. */
export const PUBLIC_REQUESTS_PER_MINUTE = 600;

export interface AccessConfig {
  /** Dominio publicado (`PUBLIC_HOSTNAME`), en minúsculas. */
  readonly publicHostname: string;
  /** `<equipo>.cloudflareaccess.com`. */
  readonly teamDomain: string;
  /** Etiqueta AUD de la aplicación de Access de la web y la API. */
  readonly audience: string;
  /** Etiqueta AUD de la aplicación de `/mcp`; sin ella, el MCP por HTTP queda cerrado. */
  readonly mcpAudience?: string | null;
  /** Único correo admitido; sin él, todo el acceso público queda cerrado. */
  readonly allowedEmail?: string | null;
}

/** Lo que el control de acceso mira de un JWT ya verificado. */
export interface AccessClaims {
  readonly email: string | null;
  /**
   * El pase se obtuvo por Managed OAuth (el que usa Claude Code), no con el login del navegador.
   * La audiencia no los distingue: Cloudflare puede incluir las dos en ambos.
   */
  readonly oauth: boolean;
}

/** Devuelve los datos de un JWT válido; si no lo es, lanza el `AppError` que corresponde. */
export type AccessVerifier = (token: string) => Promise<AccessClaims>;

/** Un verificador por aplicación de Access y el único correo admitido. */
export interface AccessVerifiers {
  /** Dominio publicado; `null` si no hay Access (entonces solo cuentan las cabeceras `cf-*`). */
  readonly publicHostname: string | null;
  readonly allowedEmail: string | null;
  readonly web: AccessVerifier | null;
  readonly mcp: AccessVerifier | null;
}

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
  { teamDomain, audience }: Pick<AccessConfig, 'teamDomain' | 'audience'>,
  keys: JWTVerifyGetKey = createRemoteJWKSet(accessCertsUrl(teamDomain)),
): AccessVerifier {
  return async (token) => {
    try {
      const { payload } = await jwtVerify(token, keys, {
        algorithms: ['RS256'],
        issuer: accessIssuer(teamDomain),
        audience,
        requiredClaims: ['exp'],
      });
      const { email, oauth } = payload;
      return {
        email: typeof email === 'string' && email !== '' ? email : null,
        oauth: oauth !== undefined,
      };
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
export function isPublicRequest(
  headers: IncomingHttpHeaders,
  publicHostname: string | null,
): boolean {
  if (publicHostname && publicHosts(publicHostname).includes(headers.host?.toLowerCase() ?? '')) {
    return true;
  }
  return Object.keys(headers).some((name) => name.startsWith('cf-'));
}

/** Arma los verificadores de la web y del MCP, que comparten las claves del equipo. */
export function createAccessVerifiers(
  access: AccessConfig | null,
  keys?: JWTVerifyGetKey,
): AccessVerifiers {
  const allowedEmail = access?.allowedEmail?.toLowerCase() ?? null;
  const publicHostname = access?.publicHostname ?? null;
  if (!access || !allowedEmail) return { publicHostname, allowedEmail: null, web: null, mcp: null };
  const { teamDomain, audience, mcpAudience } = access;
  const shared = keys ?? createRemoteJWKSet(accessCertsUrl(teamDomain));
  return {
    publicHostname,
    allowedEmail,
    web: createAccessVerifier({ teamDomain, audience }, shared),
    mcp: mcpAudience ? createAccessVerifier({ teamDomain, audience: mcpAudience }, shared) : null,
  };
}

/**
 * Controles de los pedidos públicos y de `/mcp`, que exige el JWT aunque el pedido sea local; el
 * resto de los locales pasa sin cambios. Sin verificador (Access sin configurar) no se acepta
 * ninguno. Con el pase válido, el correo tiene que ser el autorizado, y los pases de Managed OAuth
 * sirven solo en `/mcp`, que no admite otros. El límite de pedidos va antes: cuenta también los
 * rechazados.
 */
export async function registerAccessGuard(
  app: FastifyInstance,
  verifiers: AccessVerifiers,
  alerts: AccessAlertStore,
): Promise<void> {
  await app.register(rateLimit, {
    global: false,
    max: PUBLIC_REQUESTS_PER_MINUTE,
    timeWindow: '1 minute',
    allowList: (request) => !isPublicRequest(request.headers, verifiers.publicHostname),
    errorResponseBuilder: () =>
      new AppError('RATE_LIMITED', 'Demasiados pedidos. Espera un minuto.', 429),
  });
  app.addHook('onRequest', app.rateLimit());

  app.addHook('onRequest', async (request) => {
    // Se mira la ruta que eligió el enrutador, no la URL: así no se esquiva con `%xx`.
    const route = request.routeOptions.url ?? '';
    const mcp = route === MCP_HTTP_PATH;
    if (!mcp && !isPublicRequest(request.headers, verifiers.publicHostname)) return;
    const verify = mcp ? verifiers.mcp : verifiers.web;
    if (!verify) {
      throw new AppError('ACCESS_NOT_CONFIGURED', 'El acceso público no está configurado.', 403);
    }

    const token = request.headers[ACCESS_JWT_HEADER];
    if (typeof token !== 'string' || token === '') {
      throw new AppError('ACCESS_TOKEN_REQUIRED', 'Falta iniciar sesión con Access.', 401);
    }
    const claims = await verify(token);

    if (claims.email?.toLowerCase() !== verifiers.allowedEmail) {
      const detail = claims.email ? maskEmail(claims.email) : 'sin correo';
      alerts.raise('foreign_email', route || '(sin ruta)', detail);
      request.log.warn({ alert: 'foreign_email', route }, 'Alerta de acceso: correo no autorizado');
      throw new AppError('ACCESS_EMAIL_NOT_ALLOWED', 'Esta cuenta no tiene acceso.', 403);
    }
    if (claims.oauth !== mcp) {
      // Un navegador no hace `POST /mcp`: si llega sin la marca, Access dejó de ponerla.
      if (mcp && request.method === 'POST') {
        alerts.raise('missing_oauth', route);
        request.log.warn({ alert: 'missing_oauth', route }, 'Alerta de acceso: pase sin `oauth`');
      }
      throw new AppError('ACCESS_TOKEN_NOT_ALLOWED', 'Este pase no sirve para esta ruta.', 403);
    }

    if (LOCAL_ONLY_ROUTES.some((prefix) => route.startsWith(prefix))) {
      throw new AppError('NOT_FOUND', 'Ruta inexistente.', 404);
    }

    // La cookie de Access viaja sola: otro sitio no puede usarla para pedir cambios.
    const { origin } = request.headers;
    const ownOrigin = verifiers.publicHostname ? publicOrigin(verifiers.publicHostname) : null;
    if (!SAFE_METHODS.has(request.method) && origin !== undefined && origin !== ownOrigin) {
      throw new AppError('ORIGIN_NOT_ALLOWED', 'Origen no permitido.', 403);
    }
  });
}
