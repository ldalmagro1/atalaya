import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { PublishBody } from '@atalaya/contracts';
import type { Publisher } from '../reviews/publish.js';

const ReviewParams = z.object({ id: z.coerce.number().int().positive() });

/**
 * Publicación en GitHub, solo para la web: vista previa y confirmación explícita. No son
 * herramientas MCP (ADR-002).
 */
export const publishRoutes: FastifyPluginAsync<{ publisher: Publisher }> = async (
  app,
  { publisher },
) => {
  app.post('/reviews/:id/publish/preview', async (request) =>
    publisher.preview(ReviewParams.parse(request.params).id),
  );

  app.post('/reviews/:id/publish', async (request) => {
    const { id } = ReviewParams.parse(request.params);
    return publisher.publish(id, PublishBody.parse(request.body).previewHash);
  });
};
