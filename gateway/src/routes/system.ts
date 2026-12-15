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
  /** Dominio publicado; `null` en una instalación solo local. */
  publicHostname: string | null;
}

const MAX_LISTED = 30;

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
): VersionState {
  if (updating) return 'updating';
  if (typeof comparison === 'string') return 'unknown';
  if (comparison.status === 'identical') return 'up-to-date';
  if (comparison.status !== 'ahead') return 'diverged';
  return updater?.failedCommit === comparison.commits.at(-1)?.sha ? 'failed' : 'pending';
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
 * `GET /system/version` (bajo `/api`): la versión instalada frente a `main` y cómo terminó la
 * última actualización. Es de solo lectura: no actualiza ni pide actualizar.
 */
export const systemRoutes: FastifyPluginAsync<SystemRoutesOptions> = async (app, options) => {
  /** `GET /system/instance`: lo propio de esta instalación que necesita la web. Sin secretos. */
  app.get('/system/instance', async (): Promise<InstanceInfo> => ({
    accessEnabled: options.publicHostname !== null,
    publicHostname: options.publicHostname,
  }));
  app.get('/system/version', async (): Promise<VersionStatus> => {
    const now = Date.now();
    const installation: Installation = options.installDir
      ? readInstallation(options.installDir, now)
      : { installed: null, updating: false, updater: null };
    const comparison = await compare(options.github, options.updateRepo, installation.installed);
    const { installed, updater } = installation;
    return {
      checkedAt: new Date(now).toISOString(),
      state: stateOf(installation, comparison),
      installed,
      updater: updater && {
        lastResult: updater.lastResult,
        failedCommit: updater.failedCommit,
      },
      remote: remoteOf(comparison, installed),
    };
  });
};
