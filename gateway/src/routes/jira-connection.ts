import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import {
  SelectJiraSiteBody,
  type JiraConnection,
  type JiraCredentialsResponse,
} from '@atalaya/contracts';
import { AppError, requireInternalToken } from '@atalaya/core';
import type { JiraConnectionService } from '../jira/connection.js';
import { requireWebOrigin } from './web-origin.js';

const StartQuery = z.object({ repo: z.coerce.number().int().positive().optional() });
const CallbackQuery = z.object({
  state: z.string().min(1).max(200),
  code: z.string().min(1).max(4000).optional(),
  error: z.string().max(200).optional(),
});

/** El código y el `state` van en la URL: estas rutas no registran el pedido. */
const QUIET = { logLevel: 'warn' } as const;

export interface JiraConnectionRoutesOptions {
  connection: JiraConnectionService;
  allowedOrigins: string[];
}

/**
 * Rutas de la web para la conexión OAuth (se registran bajo `/api`). `start` y `callback` son
 * navegaciones: siempre terminan en una redirección, con el resultado en `?jira=`.
 */
export const jiraConnectionRoutes: FastifyPluginAsync<JiraConnectionRoutesOptions> = async (
  app,
  { connection, allowedOrigins },
) => {
  requireWebOrigin(app, allowedOrigins);

  const codeOf = (error: unknown) => (error instanceof AppError ? error.code : 'JIRA_OAUTH_ERROR');

  app.get('/jira/oauth/start', QUIET, async (request, reply) => {
    const { repo } = StartQuery.parse(request.query);
    const repoId = repo ?? null;
    reply.header('cache-control', 'no-store');
    try {
      return await reply.redirect(connection.start(repoId));
    } catch (error) {
      return reply.redirect(connection.returnUrl(repoId, codeOf(error)));
    }
  });

  app.get('/jira/oauth/callback', QUIET, async (request, reply) => {
    reply.header('cache-control', 'no-store').header('referrer-policy', 'no-referrer');
    const query = CallbackQuery.safeParse(request.query);
    let repoId: number | null = null;
    try {
      if (!query.success) throw new AppError('JIRA_OAUTH_STATE', 'Pedido inválido.', 400);
      ({ repoId } = connection.consumeState(query.data.state));
      if (!query.data.code) {
        throw new AppError('JIRA_OAUTH_DENIED', 'No se autorizó el acceso.', 400);
      }
      await connection.connect(query.data.code);
      return await reply.redirect(connection.returnUrl(repoId, 'ok'));
    } catch (error) {
      request.log.warn({ code: codeOf(error) }, 'No se completó la conexión con Jira');
      return reply.redirect(connection.returnUrl(repoId, codeOf(error)));
    }
  });

  app.get('/jira/connection', async (): Promise<JiraConnection> => connection.status());

  app.post('/jira/connection/site', async (request): Promise<JiraConnection> => {
    connection.selectSite(SelectJiraSiteBody.parse(request.body).cloudId);
    return connection.status();
  });

  app.delete('/jira/connection', async (): Promise<JiraConnection> => {
    connection.disconnect();
    return connection.status();
  });
};

/**
 * Para las herramientas: un token de acceso vigente. Exige el token interno, no lleva CORS y no
 * se ofrece por el dominio publicado (`/internal/*`).
 */
export const internalJiraRoutes: FastifyPluginAsync<{
  connection: JiraConnectionService;
  internalToken: string;
}> = async (app, { connection, internalToken }) => {
  requireInternalToken(app, internalToken);

  app.get(
    '/internal/jira/credentials',
    async (_request, reply): Promise<JiraCredentialsResponse> => {
      reply.header('cache-control', 'no-store');
      return connection.credentials();
    },
  );
};
