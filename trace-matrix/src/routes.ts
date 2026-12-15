import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import {
  DEFAULT_TRACE_ISSUE_TYPES,
  TaskIssueType,
  TraceMatrixRequest,
  TraceScanRequest,
  type TraceScope,
} from '@atalaya/contracts';
import { AppError, type RepoProvider } from '@atalaya/core';
import type { GatewayClient } from './gateway-client.js';
import type { MatrixRunner } from './matrices/runner.js';
import type { MatrixScope, MatrixStore } from './matrices/store.js';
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

export interface MatrixRoutesOptions {
  gateway: GatewayClient;
  provider: RepoProvider | null;
  matrices: MatrixStore;
  runner: MatrixRunner;
}

/** El alcance con sus valores por defecto y los tipos en un orden fijo, para compararlo. */
function resolveScope(scope: TraceScope = {}): MatrixScope {
  const wanted = new Set<string>(scope.types ?? DEFAULT_TRACE_ISSUE_TYPES);
  return {
    types: TaskIssueType.options.filter((type) => wanted.has(type)),
    sprintId: scope.sprintId ?? null,
  };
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

export const matrixRoutes: FastifyPluginAsync<MatrixRoutesOptions> = async (app, options) => {
  const { gateway, provider, matrices, runner } = options;

  /**
   * Arma una matriz en segundo plano y responde enseguida (202) con su id. Escanea antes si el
   * último escaneo es viejo, se hizo con otra configuración o se pide `refresh`.
   */
  app.post('/matrices', async (request, reply) => {
    const body = TraceMatrixRequest.parse(request.body);
    const opened = await openRepo(gateway, provider, RepoParam.parse(body.repo));
    const matrix = runner.start(opened, resolveScope(body.scope), body.refresh ?? false);
    return reply.code(202).send(matrix);
  });

  /**
   * La última matriz terminada del repositorio con el alcance por defecto, o `null` si nunca se
   * escaneó. Solo lee lo guardado: no escanea ni toca GitHub ni Jira.
   */
  app.get('/matrices/latest', async (request) => {
    const { repo } = z.object({ repo: RepoParam }).parse(request.query);
    return matrices.latestDone(repo.join('/'), resolveScope());
  });

  /** Una matriz: `running`, `done` con sus filas y hallazgos o `failed` con el error. */
  app.get('/matrices/:id', async (request) => {
    const { id } = ScanParams.parse(request.params);
    const matrix = matrices.get(id);
    if (!matrix) {
      throw new AppError(
        'MATRIX_NOT_FOUND',
        `La matriz ${id} no existe o ya no conserva su detalle: pida una nueva.`,
        404,
      );
    }
    return matrix;
  });
};
