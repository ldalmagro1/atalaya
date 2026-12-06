import { createHash } from 'node:crypto';
import { z } from 'zod';
import {
  SprintHistory,
  TaskBoard,
  TaskIssue,
  TaskSearchResult,
  TaskSprint,
  type Cached,
  type RepoConfig,
  type TaskQuery,
  type TaskReadOptions,
  type TaskSearchOptions,
  type TaskSprintState,
} from '@atalaya/contracts';
import type { Db } from '../db/open.js';
import { AppError } from '../lib/errors.js';
import type { TaskProvider } from '../tasks/types.js';
import { JiraCache } from './cache.js';
import { DEFAULT_LAST_CLOSED, latestClosed } from './history.js';

export const DEFAULT_CACHE_TTL_SECONDS = 300;

/** Operaciones cuyas entradas borra `invalidate` si no se le piden otras (no el historial). */
const VOLATILE_PREFIXES = ['boards', 'sprints:', 'sprint-issues:', 'issue:', 'search:'];

export interface CachedTaskReaderOptions {
  provider: TaskProvider;
  db: Db;
  /** `https://<sitio>.atlassian.net`: de ahí sale el sitio del `scope`. */
  baseUrl: string;
  /** Vencimiento de issues y sprints abiertos; por defecto 300. */
  ttlSeconds?: number;
  /** Para los tests. */
  now?: () => Date;
}

export interface CachedHistoryOptions extends TaskReadOptions {
  lastClosed?: number;
  onCalls?: (calls: number) => void;
}

/**
 * Las lecturas de `TaskProvider` con caché en `core_jira_cache`. Dentro del TTL no llama a Jira;
 * con `refresh: true` consulta siempre; si Jira no responde y hay un dato guardado, lo devuelve
 * con `stale: true`. El historial de un sprint cerrado completo no vence.
 */
export interface CachedTaskReader {
  searchIssues(
    config: RepoConfig,
    query: TaskQuery,
    options?: TaskSearchOptions & TaskReadOptions,
  ): Promise<Cached<TaskSearchResult>>;
  getIssue(config: RepoConfig, key: string, read?: TaskReadOptions): Promise<Cached<TaskIssue>>;
  listBoards(config: RepoConfig, read?: TaskReadOptions): Promise<Cached<TaskBoard[]>>;
  listSprints(
    config: RepoConfig,
    options?: { state?: TaskSprintState } & TaskReadOptions,
  ): Promise<Cached<TaskSprint[]>>;
  getSprintIssues(
    config: RepoConfig,
    sprintId: string,
    read?: TaskReadOptions,
  ): Promise<Cached<TaskIssue[]>>;
  getSprintHistory(
    config: RepoConfig,
    options?: CachedHistoryOptions,
  ): Promise<Cached<SprintHistory[]>>;
  /**
   * Borra las entradas del proyecto cuya clave empieza con alguno de `prefixes`; sin ellos, todas
   * menos el historial de sprints cerrados (que no cambia). Devuelve cuántas borró. Lo llama el
   * servicio de escritura (ATAL-49) tras aplicar un cambio.
   */
  invalidate(config: RepoConfig, prefixes?: string[]): number;
}

/** Orden de claves estable: la misma consulta da siempre la misma clave de caché. */
function stableJson(value: unknown): string {
  return JSON.stringify(value, (_key, item: unknown) =>
    item && typeof item === 'object' && !Array.isArray(item)
      ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => a.localeCompare(b)))
      : item,
  );
}

/** Lo que cambia el resultado de una lectura: si cambia la configuración, es otra entrada. */
function fingerprint(config: RepoConfig): string {
  const jira: Record<string, unknown> = { ...config.jira };
  // Habilitar la escritura no cambia lo que se lee.
  delete jira.writeEnabled;
  return createHash('sha256').update(stableJson(jira)).digest('hex').slice(0, 12);
}

function isUnavailable(error: unknown): boolean {
  return error instanceof AppError && error.code === 'JIRA_UNAVAILABLE';
}

export function createCachedTaskReader(options: CachedTaskReaderOptions): CachedTaskReader {
  const {
    provider,
    baseUrl,
    ttlSeconds = DEFAULT_CACHE_TTL_SECONDS,
    now = () => new Date(),
  } = options;
  const cache = new JiraCache(options.db);
  const site = new URL(baseUrl).host;
  const scopeOf = (config: RepoConfig) => `${site}/${config.jira?.projectKey ?? ''}`;
  const keyOf = (config: RepoConfig, operation: string) => `${operation}@${fingerprint(config)}`;

  function isFresh(fetchedAt: string): boolean {
    return Date.parse(fetchedAt) + ttlSeconds * 1000 > now().getTime();
  }

  interface ReadSpec<T> {
    config: RepoConfig;
    operation: string;
    schema: z.ZodType<T>;
    load: () => Promise<T>;
    read: TaskReadOptions | undefined;
    /** `true` si el dato guardado no vence nunca. */
    forever?: (data: T) => boolean;
  }

  async function cached<T>(spec: ReadSpec<T>): Promise<Cached<T>> {
    const { config, operation, schema, load, forever } = spec;
    if (!config.jira) {
      // Sin proyecto vinculado `load` falla con `JIRA_NOT_LINKED`: no hay nada que guardar.
      return { data: await load(), cachedAt: now().toISOString(), stale: false };
    }
    const scope = scopeOf(config);
    const key = keyOf(config, operation);
    const entry = cache.read(scope, key, schema);
    const reusable =
      entry !== null &&
      spec.read?.refresh !== true &&
      (forever?.(entry.payload) === true || isFresh(entry.fetchedAt));
    if (entry && reusable) return { data: entry.payload, cachedAt: entry.fetchedAt, stale: false };
    try {
      const data = await load();
      const fetchedAt = now().toISOString();
      cache.write(scope, key, data, fetchedAt);
      return { data, cachedAt: fetchedAt, stale: false };
    } catch (error) {
      if (entry && isUnavailable(error)) {
        return { data: entry.payload, cachedAt: entry.fetchedAt, stale: true };
      }
      throw error;
    }
  }

  const issues = z.array(TaskIssue);
  const historyKey = (config: RepoConfig, sprintId: string) =>
    keyOf(config, `sprint-history:${sprintId}`);

  function listSprints(
    config: RepoConfig,
    listOptions: { state?: TaskSprintState } & TaskReadOptions = {},
  ): Promise<Cached<TaskSprint[]>> {
    const { refresh, state } = listOptions;
    return cached({
      config,
      operation: `sprints:${state ?? 'all'}`,
      schema: z.array(TaskSprint),
      load: () => provider.listSprints(config, state ? { state } : {}),
      read: { refresh },
    });
  }

  return {
    searchIssues(config, query, searchOptions = {}) {
      const { refresh, ...search } = searchOptions;
      return cached({
        config,
        operation: `search:${stableJson({ query, maxResults: search.maxResults })}`,
        schema: TaskSearchResult,
        load: () => provider.searchIssues(config, query, search),
        read: { refresh },
      });
    },
    getIssue(config, key, read) {
      return cached({
        config,
        operation: `issue:${key}`,
        schema: TaskIssue,
        load: () => provider.getIssue(config, key),
        read,
      });
    },
    listBoards(config, read) {
      return cached({
        config,
        operation: 'boards',
        schema: z.array(TaskBoard),
        load: () => provider.listBoards(config),
        read,
      });
    },
    listSprints,
    getSprintIssues(config, sprintId, read) {
      return cached({
        config,
        operation: `sprint-issues:${sprintId}`,
        schema: issues,
        load: () => provider.getSprintIssues(config, sprintId),
        read,
      });
    },
    async getSprintHistory(config, historyOptions = {}) {
      const { refresh, lastClosed = DEFAULT_LAST_CLOSED, onCalls } = historyOptions;
      const list = await listSprints(config, { state: 'closed', refresh });
      const wanted = latestClosed(list.data, lastClosed);
      const scope = scopeOf(config);
      const found = new Map<string, { history: SprintHistory; fetchedAt: string }>();
      const missing: string[] = [];
      for (const sprint of wanted) {
        const entry = cache.read(scope, historyKey(config, sprint.id), SprintHistory);
        // Un historial incompleto (sin changelog de algún issue) se reintenta al vencer el TTL.
        const reusable =
          entry !== null &&
          refresh !== true &&
          (entry.payload.historyComplete || isFresh(entry.fetchedAt));
        if (entry && reusable) {
          found.set(sprint.id, { history: entry.payload, fetchedAt: entry.fetchedAt });
        } else {
          missing.push(sprint.id);
        }
      }
      if (missing.length > 0) {
        const fetchedAt = now().toISOString();
        const loaded = await provider.getSprintHistory(config, {
          sprintIds: missing,
          ...(onCalls ? { onCalls } : {}),
        });
        for (const history of loaded) {
          cache.write(scope, historyKey(config, history.sprintId), history, fetchedAt);
          found.set(history.sprintId, { history, fetchedAt });
        }
      } else {
        onCalls?.(0);
      }
      const parts = wanted.flatMap((sprint) => found.get(sprint.id) ?? []);
      const oldest = [list.cachedAt, ...parts.map((part) => part.fetchedAt)].sort()[0]!;
      return { data: parts.map((part) => part.history), cachedAt: oldest, stale: list.stale };
    },
    invalidate(config, prefixes = VOLATILE_PREFIXES) {
      const scope = scopeOf(config);
      return prefixes.reduce((total, prefix) => total + cache.clear(scope, prefix), 0);
    },
  };
}
