import type { FastifyPluginAsync } from 'fastify';
import { TraceScanRequest } from '@atalaya/contracts';
import type { RepoProvider } from '@atalaya/core';
import type { GatewayClient } from './gateway-client.js';
import { openRepo, RepoParam } from './repo-access.js';
import { scanRepository } from './scan/scan.js';
import type { ScanStore } from './scan/store.js';

export interface ScanRoutesOptions {
  gateway: GatewayClient;
  /** `null` sin `GITHUB_TOKEN`: escanear responde `GITHUB_NOT_CONFIGURED`. */
  provider: RepoProvider | null;
  scans: ScanStore;
  now: () => Date;
}

export const scanRoutes: FastifyPluginAsync<ScanRoutesOptions> = async (app, options) => {
  const { gateway, provider, scans, now } = options;

  /**
   * Escanea el repositorio y guarda las referencias encontradas. Es síncrono: la lectura de los
   * archivos de prueba tiene un tiempo máximo (`READ_BUDGET_MS`) para responder antes de que el
   * gateway corte el pedido.
   */
  app.post('/scans', async (request, reply) => {
    const body = TraceScanRequest.parse(request.body);
    const name = RepoParam.parse(body.repo);
    const opened = await openRepo(gateway, provider, name);
    const ref = { owner: opened.repo.owner, name: opened.repo.name };
    const result = await scanRepository({
      provider: opened.provider,
      ref,
      idPattern: opened.jira.idPattern,
      projectKey: opened.jira.projectKey,
      testGlobs: opened.settings.testGlobs,
      baseBranch: opened.settings.baseBranch ?? opened.repo.config.github.defaultBranch,
      ignoreBranches: opened.settings.ignoreBranches,
      clock: () => now().getTime(),
    });
    const summary = scans.save({
      ...result,
      repo: `${ref.owner}/${ref.name}`,
      scannedAt: now().toISOString(),
    });
    return reply.code(201).send(summary);
  });
};
