import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import type { AccessAlertsResponse } from '@atalaya/contracts';
import { AppError } from '@atalaya/core';
import type { AccessAlertStore } from '../access-alerts.js';

const params = z.object({ id: z.coerce.number().int().positive() });

/** Alertas del control de acceso (bajo `/api`): verlas y descartarlas. */
export const accessAlertRoutes: FastifyPluginAsync<{ alerts: AccessAlertStore }> = async (
  app,
  { alerts },
) => {
  app.get('/access/alerts', async (): Promise<AccessAlertsResponse> => ({ alerts: alerts.open() }));

  app.post('/access/alerts/:id/dismiss', async (request): Promise<AccessAlertsResponse> => {
    const { id } = params.parse(request.params);
    if (!alerts.dismiss(id)) {
      throw new AppError('ALERT_NOT_FOUND', 'La alerta no existe o ya se descartó.', 404);
    }
    return { alerts: alerts.open() };
  });
};
