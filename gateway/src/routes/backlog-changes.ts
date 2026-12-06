import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import {
  ApplyChangeBody,
  ChangeSetInput,
  type BacklogChange,
  type BacklogChangeCreated,
  type BacklogChangeListResponse,
  type ChangePreview,
} from '@atalaya/contracts';
import { AppError, requireInternalToken } from '@atalaya/core';
import type { BacklogEngine } from '../backlog/engine.js';
import type { BacklogChangeStore } from '../backlog/store.js';
import type { RepoStore } from '../repos/repo-store.js';
import { repoNotFound } from './repos.js';

const IdParams = z.object({ id: z.coerce.number().int().positive() });
const ListQuery = z.object({ repo: z.coerce.number().int().positive() });

/** Dónde revisa el usuario un cambio propuesto: una ruta de la web, sin dominio. */
export const reviewPath = (id: number) => `/backlog-changes?change=${id}`;

export interface BacklogRoutesOptions {
  engine: BacklogEngine;
  store: BacklogChangeStore;
  repos: RepoStore;
  /** Orígenes de la web: aplicar y deshacer solo se aceptan desde ellos. */
  allowedOrigins: string[];
}

/**
 * Rutas de la web para los cambios al backlog (se registran bajo `/api`). Aplicar y deshacer no
 * están en el manifest MCP ni son herramientas: solo se llega desde la web, con confirmación.
 *
 * - `GET /backlog-changes?repo=` historial de un repositorio.
 * - `GET /backlog-changes/:id/preview` vista previa con los valores actuales de Jira.
 * - `POST /backlog-changes/:id/apply` body `{ previewHash }`.
 * - `POST /backlog-changes/:id/undo`.
 * - `POST /backlog-changes/:id/discard`: descarta un cambio pendiente (solo local).
 */
export const backlogChangeRoutes: FastifyPluginAsync<BacklogRoutesOptions> = async (
  app,
  { engine, store, repos, allowedOrigins },
) => {
  // Una escritura exige el `Origin` de la web: otro sitio, o un cliente sin él, no puede
  // disparar un cambio en Jira con la sesión del navegador (ADR-004).
  app.addHook('onRequest', async (request) => {
    if (request.method === 'GET' || request.method === 'HEAD' || request.method === 'OPTIONS')
      return;
    const { origin, host } = request.headers;
    const sameOrigin = host !== undefined && origin === `http://${host}`;
    if (origin === undefined || !(allowedOrigins.includes(origin) || sameOrigin)) {
      throw new AppError('ORIGIN_NOT_ALLOWED', 'Origen no permitido.', 403);
    }
  });

  app.get('/backlog-changes', async (request): Promise<BacklogChangeListResponse> => {
    const { repo } = ListQuery.parse(request.query);
    if (!repos.get(repo)) throw repoNotFound(repo);
    return { changes: store.list(repo) };
  });

  app.get('/backlog-changes/:id/preview', async (request): Promise<ChangePreview> => {
    const { id } = IdParams.parse(request.params);
    return engine.preview(id);
  });

  app.post('/backlog-changes/:id/apply', async (request): Promise<BacklogChange> => {
    const { id } = IdParams.parse(request.params);
    const { previewHash } = ApplyChangeBody.parse(request.body);
    return engine.apply(id, previewHash);
  });

  app.post('/backlog-changes/:id/discard', async (request): Promise<BacklogChange> => {
    const { id } = IdParams.parse(request.params);
    return engine.discard(id);
  });

  app.post('/backlog-changes/:id/undo', async (request): Promise<BacklogChange> => {
    const { id } = IdParams.parse(request.params);
    return engine.undo(id);
  });
};

/**
 * Ruta interna de las herramientas: registra un cambio propuesto (queda pendiente) y devuelve
 * dónde revisarlo. Exige el token interno y no lleva CORS. No aplica nada.
 */
export const internalBacklogRoutes: FastifyPluginAsync<{
  engine: BacklogEngine;
  internalToken: string;
}> = async (app, { engine, internalToken }) => {
  requireInternalToken(app, internalToken);

  app.post('/internal/backlog-changes', async (request, reply): Promise<BacklogChangeCreated> => {
    const change = engine.register(ChangeSetInput.parse(request.body));
    return reply.code(201).send({ id: change.id, reviewUrl: reviewPath(change.id) });
  });
};
