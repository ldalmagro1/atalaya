import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { TraceScanRequest } from '@atalaya/contracts';
import { AppError, type RepoProvider } from '@atalaya/core';
import type { GatewayClient } from './gateway-client.js';
import { openRepo, RepoParam } from './repo-access.js';
import type { ScanRunner } from './scan/runner.js';
import type { ScanStore } from './scan/store.js';

export interface ScanRoutesOptions {
  gateway: GatewayClient;
  /** `null` sin `GITHUB_TOKEN`: escanear responde `GITHUB_NOT_CONFIGURED`. */
  provider: RepoProvider | null;
  scans: ScanStore;
  runner: ScanRunner;
}

const ScanParams = z.object({ id: z.coerce.number().int().positive() });

export const scanRoutes: FastifyPluginAsync<ScanRoutesOptions> = async (app, options) => {
  const { gateway, provider, scans, runner } = options;

  /**
   * Empieza un escaneo en segundo plano y responde enseguida (202) con su id; el resultado se
   * consulta con `GET /scans/:id`. Lo que se puede comprobar sin GitHub (repositorio, herramienta,
   * Jira, token) falla en el mismo pedido. Si el repositorio ya tiene uno en curso, devuelve ese.
   */
  app.post('/scans', async (request, reply) => {
    const body = TraceScanRequest.parse(request.body);
    const opened = await openRepo(gateway, provider, RepoParam.parse(body.repo));
    return reply.code(202).send(runner.start(opened));
  });

  /** Un escaneo: `running`, `done` con su resumen o `failed` con el error. */
  app.get('/scans/:id', async (request) => {
    const { id } = ScanParams.parse(request.params);
    const scan = scans.get(id);
    if (!scan) throw new AppError('SCAN_NOT_FOUND', `El escaneo ${id} no existe.`, 404);
    return scan;
  });
};
