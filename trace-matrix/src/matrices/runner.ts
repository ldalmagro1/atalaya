import type { FastifyBaseLogger } from 'fastify';
import type { TaskQuery, TraceMatrix } from '@atalaya/contracts';
import { AppError, readIssuesByKeys, type WithTaskReader } from '@atalaya/core';
import { buildMatrix } from '../matrix.js';
import type { OpenedRepo } from '../repo-access.js';
import type { ScanRunner } from '../scan/runner.js';
import type { ScanData, ScanStore } from '../scan/store.js';
import type { MatrixError, MatrixScope, MatrixStore } from './store.js';

/** Un escaneo más viejo que esto se vuelve a hacer. */
export const SCAN_MAX_AGE_MS = 15 * 60 * 1000;

/** No dice nada de la matriz: los puntos no se usan. */
const IGNORED_JIRA_WARNING = 'STORY_POINTS_FIELD_NOT_CONFIGURED';

const UNEXPECTED: MatrixError = {
  code: 'MATRIX_FAILED',
  message: 'La matriz falló por un error inesperado: vuelva a intentarlo.',
};

/** El error de una matriz cortada por un reinicio del servicio. */
export const MATRIX_INTERRUPTED: MatrixError = {
  code: 'MATRIX_INTERRUPTED',
  message: 'La matriz se cortó porque el servicio se reinició: vuelva a pedirla.',
};

export interface MatrixRunnerOptions {
  matrices: MatrixStore;
  scans: ScanStore;
  scanner: ScanRunner;
  jira: WithTaskReader;
  now: () => Date;
  log: FastifyBaseLogger;
}

/** Arma las matrices en segundo plano: una por repositorio y alcance a la vez. */
export class MatrixRunner {
  readonly #running = new Set<Promise<void>>();
  readonly #options: MatrixRunnerOptions;

  constructor(options: MatrixRunnerOptions) {
    this.#options = options;
  }

  start(opened: OpenedRepo, scope: MatrixScope, refresh: boolean): TraceMatrix {
    const { matrices, now, log } = this.#options;
    const { owner, name } = opened.repo;
    const { matrix, created } = matrices.start(`${owner}/${name}`, scope, now().toISOString());
    if (!created) return matrix;

    const task = (async () => {
      try {
        await this.#build(matrix.matrixId, opened, scope, refresh);
      } catch (error) {
        const known = error instanceof AppError;
        if (!known) log.error({ err: error, matrixId: matrix.matrixId }, 'Matriz fallida');
        try {
          matrices.fail(
            matrix.matrixId,
            known ? { code: error.code, message: error.message } : UNEXPECTED,
            now().toISOString(),
          );
        } catch (storeError) {
          // P. ej. la base ya se cerró: al reiniciar, la matriz se marca como interrumpida.
          log.error({ err: storeError }, 'No se pudo guardar la matriz fallida');
        }
      }
    })();
    this.#running.add(task);
    void task.finally(() => this.#running.delete(task));
    return matrix;
  }

  /** Espera a que terminen las que están en curso (al cerrar el servicio). */
  async idle(): Promise<void> {
    await Promise.all([...this.#running]);
  }

  async #build(matrixId: number, opened: OpenedRepo, scope: MatrixScope, refresh: boolean) {
    const { matrices, scans, scanner, now } = this.#options;
    const since = refresh ? null : new Date(now().getTime() - SCAN_MAX_AGE_MS).toISOString();
    const scanId = await scanner.ensure(opened, since);
    // Se lee enseguida: un escaneo posterior puede borrar los viejos.
    const scan = scans.data(scanId);
    if (!scan) throw new AppError('SCAN_NOT_FOUND', 'El escaneo ya no está: reintente.', 502);

    const read = await this.#readIssues(opened, scope, scan, refresh);
    const { rows, findings, coverage } = buildMatrix({
      issues: read.issues.filter((issue) => scope.types.includes(issue.type)),
      knownKeys: read.knownKeys,
      baseBranch: scan.baseBranch,
      refs: scan.refs,
      similar: scan.similar,
      pulls: scan.pulls,
      commits: scan.commits,
    });
    matrices.finish(
      matrixId,
      {
        scanId,
        scannedAt: scan.scannedAt,
        issuesReadAt: read.readAt,
        stale: read.stale,
        coverage,
        rows,
        findings,
        warnings: [...scan.warnings, ...read.warnings],
      },
      now().toISOString(),
    );
  }

  /** Los issues del proyecto (o del sprint) y cuáles de las keys referenciadas existen. */
  #readIssues(opened: OpenedRepo, scope: MatrixScope, scan: ScanData, refresh: boolean) {
    const config = opened.repo.config;
    const read = refresh ? { refresh: true } : {};
    const query: TaskQuery = scope.sprintId
      ? { scope: 'sprint', sprintId: scope.sprintId }
      : { scope: 'project' };
    return this.#options.jira(async (reader) => {
      const search = await reader.searchIssues(config, query, read);
      const found = new Set(search.data.issues.map((issue) => issue.key));
      const others = await readIssuesByKeys(
        reader,
        config,
        scan.refs.map((ref) => ref.issueKey).filter((key) => !found.has(key)),
        read,
      );
      const reads = [search, ...others.reads];
      return {
        issues: search.data.issues,
        knownKeys: new Set([...found, ...others.issues.keys()]),
        warnings: (search.data.warnings ?? []).filter((code) => code !== IGNORED_JIRA_WARNING),
        // La lectura más vieja, y si alguna salió de la caché sin Jira.
        readAt: reads.map((item) => item.cachedAt).sort()[0]!,
        stale: reads.some((item) => item.stale),
      };
    });
  }
}
