import type { FastifyBaseLogger } from 'fastify';
import type { Cached, TaskIssue, TraceMatrix } from '@atalaya/contracts';
import {
  AppError,
  readIssuesByKeys,
  type CachedTaskReader,
  type WithTaskReader,
} from '@atalaya/core';
import { createIdMatcher } from '../extract/pattern.js';
import { buildMatrix, type MatrixResult } from '../matrix.js';
import type { OpenedRepo } from '../repo-access.js';
import { scanInput, type ScanRunner } from '../scan/runner.js';
import { scanConfigKey } from '../scan/scan.js';
import type { ScanData, ScanStore } from '../scan/store.js';
import { readPullCommitRefs } from './pull-commits.js';
import type { MatrixError, MatrixScope, MatrixStore } from './store.js';

/** Un escaneo más viejo que esto se vuelve a hacer. */
export const SCAN_MAX_AGE_MS = 15 * 60 * 1000;

/** La lectura del proyecto llegó al tope: lo que falte hay que pedirlo por key. */
const TRUNCATED_JIRA_WARNING = 'JIRA_MAX_PAGES_REACHED';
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

/** Lo leído de Jira para una matriz. */
interface Backlog {
  /** Los issues del alcance (el proyecto entero o el sprint), sin filtrar por tipo. */
  scoped: TaskIssue[];
  /** Todos los que se conocen: el proyecto y los pedidos por key. */
  known: Map<string, TaskIssue>;
  truncated: boolean;
  warnings: string[];
  reads: Cached<unknown>[];
}

export interface MatrixRunnerOptions {
  matrices: MatrixStore;
  scans: ScanStore;
  scanner: ScanRunner;
  jira: WithTaskReader;
  now: () => Date;
  log: FastifyBaseLogger;
}

/** Arma las matrices en segundo plano: una por repositorio y pedido igual a la vez. */
export class MatrixRunner {
  readonly #running = new Set<Promise<void>>();
  readonly #options: MatrixRunnerOptions;

  constructor(options: MatrixRunnerOptions) {
    this.#options = options;
  }

  start(opened: OpenedRepo, scope: MatrixScope, refresh: boolean): TraceMatrix {
    const { matrices, now, log } = this.#options;
    const { owner, name } = opened.repo;
    const config = JSON.stringify([scanConfigKey(scanInput(opened)), opened.jira]);
    const { matrix, created } = matrices.start(
      `${owner}/${name}`,
      scope,
      { config, refresh },
      now().toISOString(),
    );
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

    const read = refresh ? { refresh: true } : {};
    const backlog = await this.#readBacklog(opened, scope, scan, read);
    const crossed = await this.#cross(opened, scope, scan, backlog, read);
    matrices.finish(
      matrixId,
      {
        scanId,
        scannedAt: scan.scannedAt,
        // La lectura más vieja, y si alguna salió de la caché sin Jira.
        issuesReadAt: backlog.reads.map((item) => item.cachedAt).sort()[0]!,
        stale: backlog.reads.some((item) => item.stale),
        coverage: crossed.coverage,
        rows: crossed.rows,
        findings: crossed.findings,
        warnings: [...new Set([...scan.warnings, ...backlog.warnings, ...crossed.warnings])],
      },
      now().toISOString(),
    );
  }

  /**
   * Cruza y, para los PRs que quedan como código sin requerimiento, mira además sus commits y
   * vuelve a cruzar.
   */
  async #cross(
    opened: OpenedRepo,
    scope: MatrixScope,
    scan: ScanData,
    backlog: Backlog,
    read: { refresh?: boolean },
  ): Promise<MatrixResult & { warnings: string[] }> {
    const { jira, settings, repo, provider } = opened;
    const cross = (refs: ScanData['refs'], similar: ScanData['similar']) =>
      buildMatrix({
        issues: backlog.scoped.filter((issue) => scope.types.includes(issue.type)),
        knownKeys: new Set(backlog.known.keys()),
        epics: new Map(
          [...backlog.known.values()]
            .filter((issue) => issue.type === 'epic')
            .map((issue) => [issue.key, issue.summary]),
        ),
        parents: new Map(
          [...backlog.known.values()].flatMap((issue) =>
            issue.type === 'subtask' && issue.parentKey ? [[issue.key, issue.parentKey]] : [],
          ),
        ),
        ignoreBranches: settings.ignoreBranches,
        baseBranch: scan.baseBranch,
        refs,
        similar,
        pulls: scan.pulls,
        commits: scan.commits,
      });

    const first = cross(scan.refs, scan.similar);
    const orphanIds = new Set(first.rows.map((row) => row.id));
    const orphans = scan.pulls.filter((pull) => orphanIds.has(`pr:${pull.number}`));
    if (orphans.length === 0) return { ...first, warnings: [] };

    const extra = await readPullCommitRefs(
      provider,
      { owner: repo.owner, name: repo.name },
      createIdMatcher(jira.idPattern, jira.projectKey),
      orphans,
    );
    if (backlog.truncated) {
      await this.#options.jira((reader) =>
        this.#readMissing(reader, opened, backlog, extra.refs, read),
      );
    }
    return {
      ...cross([...scan.refs, ...extra.refs], [...scan.similar, ...extra.similar]),
      warnings: extra.truncated ? ['PULL_COMMITS_TRUNCATED'] : [],
    };
  }

  /**
   * El proyecto entero (una sola lectura, que queda en la caché) dice qué keys existen; con un
   * sprint como alcance se lee además el sprint.
   */
  #readBacklog(
    opened: OpenedRepo,
    scope: MatrixScope,
    scan: ScanData,
    read: { refresh?: boolean },
  ): Promise<Backlog> {
    const config = opened.repo.config;
    return this.#options.jira(async (reader) => {
      const project = await reader.searchIssues(config, { scope: 'project' }, read);
      const sprint = scope.sprintId
        ? await reader.searchIssues(config, { scope: 'sprint', sprintId: scope.sprintId }, read)
        : null;
      const searches = sprint ? [project, sprint] : [project];
      const warnings = searches.flatMap((search) => search.data.warnings ?? []);
      const backlog: Backlog = {
        scoped: (sprint ?? project).data.issues,
        known: new Map(
          searches.flatMap((search) => search.data.issues).map((issue) => [issue.key, issue]),
        ),
        truncated: (project.data.warnings ?? []).includes(TRUNCATED_JIRA_WARNING),
        warnings: warnings.filter((code) => code !== IGNORED_JIRA_WARNING),
        reads: searches,
      };
      if (backlog.truncated) {
        await this.#readMissing(reader, opened, backlog, scan.refs, read);
      }
      return backlog;
    });
  }

  /**
   * Las keys referenciadas que no vinieron en la lectura del proyecto no existen, salvo que esa
   * lectura haya llegado al tope: solo entonces se piden por key.
   */
  async #readMissing(
    reader: CachedTaskReader,
    opened: OpenedRepo,
    backlog: Backlog,
    refs: ScanData['refs'],
    read: { refresh?: boolean },
  ): Promise<void> {
    const found = await readIssuesByKeys(
      reader,
      opened.repo.config,
      refs.map((ref) => ref.issueKey).filter((key) => !backlog.known.has(key)),
      read,
    );
    for (const [key, issue] of found.issues) backlog.known.set(key, issue);
    backlog.reads.push(...found.reads);
  }
}
