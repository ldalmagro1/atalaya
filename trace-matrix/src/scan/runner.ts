import type { FastifyBaseLogger } from 'fastify';
import type { TraceScan } from '@atalaya/contracts';
import { AppError } from '@atalaya/core';
import type { OpenedRepo } from '../repo-access.js';
import { scanRepository } from './scan.js';
import type { ScanError, ScanStore } from './store.js';

/** Lo que se guarda cuando un escaneo falla por algo que no es un `AppError`. */
const UNEXPECTED: ScanError = {
  code: 'SCAN_FAILED',
  message: 'El escaneo falló por un error inesperado: vuelva a intentarlo.',
};

/** El error de un escaneo cortado por un reinicio del servicio. */
export const INTERRUPTED: ScanError = {
  code: 'SCAN_INTERRUPTED',
  message: 'El escaneo se cortó porque el servicio se reinició: vuelva a escanear.',
};

/** Corre los escaneos en segundo plano, uno por repositorio a la vez. */
export class ScanRunner {
  readonly #running = new Set<Promise<void>>();
  readonly #scans: ScanStore;
  readonly #now: () => Date;
  readonly #log: FastifyBaseLogger;

  constructor(scans: ScanStore, now: () => Date, log: FastifyBaseLogger) {
    this.#scans = scans;
    this.#now = now;
    this.#log = log;
  }

  /** Registra el escaneo y lo lanza; si el repositorio ya tiene uno en curso, devuelve ese. */
  start(opened: OpenedRepo): TraceScan {
    const { repo, jira, provider, settings } = opened;
    const ref = { owner: repo.owner, name: repo.name };
    const { scan, created } = this.#scans.start(`${ref.owner}/${ref.name}`, this.#timestamp());
    if (!created) return scan;

    const task = (async () => {
      try {
        const result = await scanRepository({
          provider,
          ref,
          idPattern: jira.idPattern,
          projectKey: jira.projectKey,
          testGlobs: settings.testGlobs,
          baseBranch: settings.baseBranch ?? repo.config.github.defaultBranch,
          ignoreBranches: settings.ignoreBranches,
        });
        this.#scans.finish(scan.scanId, result, this.#timestamp());
      } catch (error) {
        this.#fail(scan.scanId, error);
      }
    })();
    this.#running.add(task);
    void task.finally(() => this.#running.delete(task));
    return scan;
  }

  /** Espera a que terminen los escaneos en curso (al cerrar el servicio). */
  async idle(): Promise<void> {
    await Promise.all([...this.#running]);
  }

  #fail(scanId: number, error: unknown) {
    const known = error instanceof AppError;
    if (!known) this.#log.error({ err: error, scanId }, 'Escaneo fallido por un error inesperado');
    try {
      this.#scans.fail(
        scanId,
        known ? { code: error.code, message: error.message } : UNEXPECTED,
        this.#timestamp(),
      );
    } catch (storeError) {
      // P. ej. la base ya se cerró: al reiniciar, el escaneo se marca como interrumpido.
      this.#log.error({ err: storeError, scanId }, 'No se pudo guardar el escaneo fallido');
    }
  }

  #timestamp() {
    return this.#now().toISOString();
  }
}
