import type { FastifyBaseLogger } from 'fastify';
import type { TraceScan } from '@atalaya/contracts';
import { AppError } from '@atalaya/core';
import type { OpenedRepo } from '../repo-access.js';
import { scanConfigKey, scanRepository, type ScanInput } from './scan.js';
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

export function scanInput(opened: OpenedRepo): ScanInput {
  const { repo, jira, provider, settings } = opened;
  return {
    provider,
    ref: { owner: repo.owner, name: repo.name },
    idPattern: jira.idPattern,
    projectKey: jira.projectKey,
    testGlobs: settings.testGlobs,
    baseBranch: settings.baseBranch ?? repo.config.github.defaultBranch,
    ignoreBranches: settings.ignoreBranches,
  };
}

interface ActiveScan {
  configKey: string;
  done: Promise<void>;
}

const repoKey = ({ owner, name }: { owner: string; name: string }) =>
  `${owner}/${name}`.toLowerCase();

/** Corre los escaneos en segundo plano, uno por repositorio a la vez. */
export class ScanRunner {
  readonly #active = new Map<string, ActiveScan>();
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
    const input = scanInput(opened);
    const repo = repoKey(input.ref);
    const { scan, created } = this.#scans.start(
      `${input.ref.owner}/${input.ref.name}`,
      this.#timestamp(),
    );
    if (!created) return scan;

    const task = (async () => {
      try {
        const result = await scanRepository(input);
        this.#scans.finish(scan.scanId, result, this.#timestamp());
      } catch (error) {
        this.#fail(scan.scanId, error);
      } finally {
        this.#active.delete(repo);
      }
    })();
    this.#active.set(repo, { configKey: scanConfigKey(input), done: task });
    return scan;
  }

  /**
   * El escaneo con el que armar una matriz: el último, si se hizo con la configuración actual y
   * no antes de `since`; si no, uno nuevo (o el que ya esté en curso), que se espera. Con `since`
   * en `null` (`refresh`), no sirve el que ya estaba en curso al pedirlo.
   */
  async ensure(opened: OpenedRepo, since: string | null): Promise<number> {
    const input = scanInput(opened);
    const repo = repoKey(input.ref);
    const configKey = scanConfigKey(input);
    if (since !== null) {
      const recent = this.#scans.findRecent(
        `${input.ref.owner}/${input.ref.name}`,
        configKey,
        since,
      );
      if (recent !== null) return recent;
    }
    // Uno en curso con otra configuración (o anterior a un `refresh`) no sirve: se espera a que
    // termine y se lanza otro.
    const previous = since === null ? this.#active.get(repo) : undefined;
    let current = this.#active.get(repo);
    while (current && (current === previous || current.configKey !== configKey)) {
      await current.done;
      current = this.#active.get(repo);
    }
    const { scanId } = this.start(opened);
    await this.#active.get(repo)?.done;
    const scan = this.#scans.get(scanId);
    if (scan?.status === 'failed') {
      throw new AppError(scan.error.code, scan.error.message, 502);
    }
    return scanId;
  }

  /** Espera a que terminen los escaneos en curso (al cerrar el servicio). */
  async idle(): Promise<void> {
    await Promise.all([...this.#active.values()].map((scan) => scan.done));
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
