import type { FastifyPluginAsync } from 'fastify';
import type { InstanceInfo, VersionState, VersionStatus } from '@atalaya/contracts';
import { AppError, compareWithBranch, type BranchComparison, type GitHubApi } from '@atalaya/core';
import { readInstallation, type Installation } from '../installation.js';

export interface SystemRoutesOptions {
  github: GitHubApi | null;
  /** Raíz de la instalación que se informa; `null` si no se conoce (tests). */
  installDir: string | null;
  /** Repositorio contra cuyo `main` se compara (`UPDATE_REPO`); `null` si no está configurado. */
  updateRepo: { readonly owner: string; readonly name: string } | null;
  /** Hora de la corrida diaria del actualizador (`UPDATE_TIME`). */
  updateTime: string;
  /** Dominio publicado; `null` en una instalación solo local. */
  publicHostname: string | null;
}

/** La tarea revisa cada minuto: con este margen ya no está revisando. */
const STALE_MS = 5 * 60_000;
/** Un cambio más viejo que esto ya tuvo su corrida diaria. */
const DAY_MS = 24 * 60 * 60_000;
const MAX_LISTED = 30;

const iso = (time: number | null) => (time === null ? null : new Date(time).toISOString());

/** La comparación con `main`, o el motivo por el que no se pudo hacer. */
async function compare(
  github: GitHubApi | null,
  repo: SystemRoutesOptions['updateRepo'],
  installed: string | null,
): Promise<BranchComparison | string> {
  if (!installed) return 'No se pudo saber qué versión está instalada.';
  if (!repo) return 'Falta UPDATE_REPO (owner/name): sin él no se sabe qué repositorio consultar.';
  if (!github) return 'Falta GITHUB_TOKEN: sin él no se puede consultar main.';
  try {
    return await compareWithBranch(github, repo, installed, 'main');
  } catch (error) {
    if (error instanceof AppError) return error.message;
    throw error;
  }
}

function stateOf(
  { updating, updater }: Installation,
  comparison: BranchComparison | string,
  now: number,
): VersionState {
  if (updating) return 'updating';
  if (typeof comparison === 'string') return 'unknown';
  if (comparison.status === 'identical') return 'up-to-date';
  if (comparison.status !== 'ahead') return 'diverged';
  if (!updater) return 'pending';
  if (updater.failedCommit === comparison.commits.at(-1)?.sha) return 'failed';
  const oldest = Date.parse(comparison.commits[0]?.date ?? '');
  const missedRun = updater.lastScheduledRun !== null && updater.lastScheduledRun > oldest;
  return missedRun || now - oldest > DAY_MS ? 'overdue' : 'pending';
}

function remoteOf(
  comparison: BranchComparison | string,
  installed: string | null,
): VersionStatus['remote'] {
  if (typeof comparison === 'string' || !installed) {
    return { ok: false, message: String(comparison) };
  }
  return {
    ok: true,
    head: comparison.commits.at(-1)?.sha ?? installed,
    pending: comparison.commits.slice(-MAX_LISTED).reverse(),
    totalPending: comparison.aheadBy,
  };
}

/**
 * `GET /system/version` (bajo `/api`): la versión instalada frente a `main` y cómo está el
 * actualizador. Es de solo lectura: no actualiza ni pide actualizar.
 */
export const systemRoutes: FastifyPluginAsync<SystemRoutesOptions> = async (app, options) => {
  /** `GET /system/instance`: lo propio de esta instalación que necesita la web. Sin secretos. */
  app.get('/system/instance', async (): Promise<InstanceInfo> => ({
    accessEnabled: options.publicHostname !== null,
    publicHostname: options.publicHostname,
    updateTime: options.updateTime,
  }));
  app.get('/system/version', async (): Promise<VersionStatus> => {
    const now = Date.now();
    const installation: Installation = options.installDir
      ? readInstallation(options.installDir, now)
      : { installed: null, updating: false, updater: null };
    const comparison = await compare(options.github, options.updateRepo, installation.installed);
    const { installed, updating, updater } = installation;
    return {
      checkedAt: new Date(now).toISOString(),
      state: stateOf(installation, comparison, now),
      installed,
      updater: updater && {
        lastCheck: iso(updater.lastCheck),
        stale: !updating && (updater.lastCheck === null || now - updater.lastCheck > STALE_MS),
        lastScheduledRun: iso(updater.lastScheduledRun),
        lastResult: updater.lastResult,
        failedCommit: updater.failedCommit,
      },
      remote: remoteOf(comparison, installed),
    };
  });
};
