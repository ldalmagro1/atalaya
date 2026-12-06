import { z } from 'zod';
import type { JiraConfig, SprintHistory, TaskIssue, TaskSprint } from '@atalaya/contracts';
import { toIso, type IssueReader } from './issues.js';
import { listStatuses } from './options.js';
import type { JiraRequest } from './request.js';
import { requireBoard, listBoardSprints } from './sprints.js';
import { computeSprintHistory, type ChangeEvent, type HistoryIssue } from './sprintHistory.js';

export const DEFAULT_LAST_CLOSED = 10;
const CHANGELOG_PAGE_SIZE = 100;
const MAX_CHANGELOG_PAGES = 20;

const changelogSchema = z.looseObject({
  isLast: z.boolean().optional(),
  values: z.array(
    z.looseObject({
      created: z.string(),
      items: z.array(
        z.looseObject({
          field: z.string(),
          fieldId: z.string().nullish(),
          from: z.string().nullish(),
          to: z.string().nullish(),
        }),
      ),
    }),
  ),
});

/** `toString` es también un método de todo objeto: solo vale si el item lo trae como propio. */
function ownString(item: object, key: string): string | null {
  const value = Object.hasOwn(item, key) ? (item as Record<string, unknown>)[key] : null;
  return typeof value === 'string' ? value : null;
}

export interface HistoryOptions {
  /** Cuántos sprints cerrados, los más recientes; por defecto 10. */
  lastClosed?: number;
  /** Se llama al terminar con la cantidad de pedidos que se hicieron a Jira. */
  onCalls?: (calls: number) => void;
  /** Solo estos sprints cerrados, sin importar `lastClosed`: lo usa la caché con los que faltan. */
  sprintIds?: string[];
}

export interface HistoryReaderOptions {
  request: JiraRequest;
  issues: IssueReader;
  /** Cantidad de pedidos hechos hasta ahora. */
  calls: () => number;
}

export interface HistoryReader {
  getSprintHistory(jira: JiraConfig, options?: HistoryOptions): Promise<SprintHistory[]>;
}

const byCompletion = (a: TaskSprint, b: TaskSprint) =>
  Date.parse(b.completeDate ?? '') - Date.parse(a.completeDate ?? '');

/** Los `count` sprints cerrados con `completeDate` más reciente, del más nuevo al más viejo. */
export function latestClosed(sprints: TaskSprint[], count: number): TaskSprint[] {
  return sprints
    .filter((sprint) => sprint.completeDate !== null)
    .sort(byCompletion)
    .slice(0, Math.max(count, 0));
}

function toHistoryIssue(issue: TaskIssue): HistoryIssue {
  return {
    key: issue.key,
    points: issue.points,
    statusName: issue.status.name,
    statusCategory: issue.status.category,
    sprintIds: issue.sprintIds,
    resolvedAt: issue.resolvedAt,
  };
}

export function createHistoryReader({
  request,
  issues,
  calls,
}: HistoryReaderOptions): HistoryReader {
  /** El historial de un issue, o `null` si no está disponible (salvo credenciales inválidas). */
  async function readChangelog(projectKey: string, key: string): Promise<ChangeEvent[] | null> {
    const events: ChangeEvent[] = [];
    for (let page = 0; page < MAX_CHANGELOG_PAGES; page += 1) {
      const query = new URLSearchParams({
        startAt: String(events.length),
        maxResults: String(CHANGELOG_PAGE_SIZE),
      });
      const path = `/rest/api/3/issue/${encodeURIComponent(key)}/changelog?${query}`;
      const res = await request.send(path, projectKey, { retry: true });
      if (res.status === 401) throw request.error(401, projectKey);
      if (!res.ok) return null;
      const parsed = changelogSchema.safeParse(await res.json().catch(() => null));
      if (!parsed.success) return null;
      for (const value of parsed.data.values) {
        events.push({
          at: toIso(value.created),
          items: value.items.map((item) => ({
            ...item,
            fromText: ownString(item, 'fromString'),
            toText: ownString(item, 'toString'),
          })),
        });
      }
      if (parsed.data.isLast !== false || parsed.data.values.length === 0) return events;
    }
    return null;
  }

  return {
    async getSprintHistory(jira, options = {}) {
      requireBoard(jira);
      const startCalls = calls();
      const projectKey = jira.projectKey;
      const wanted = options.lastClosed ?? DEFAULT_LAST_CLOSED;
      const allClosed = await listBoardSprints(request, jira, 'closed');
      const only = options.sprintIds ? new Set(options.sprintIds) : null;
      const closed = only
        ? latestClosed(allClosed, allClosed.length).filter((sprint) => only.has(sprint.id))
        : latestClosed(allClosed, wanted);
      const result: SprintHistory[] = [];
      if (closed.length > 0) {
        const sprintFieldId = await issues.getSprintFieldId(projectKey);
        // Un issue arrastrado reaparece en varios sprints: su historial se pide una sola vez.
        const changelogCache = new Map<string, Promise<ChangeEvent[] | null>>();
        const statusCategories = new Map(
          (await listStatuses(request, projectKey)).map((s) => [s.name, s.category] as const),
        );
        for (const sprint of closed) {
          const found = await issues.searchIssues(jira, { scope: 'sprint', sprintId: sprint.id });
          const changelogs = new Map<string, ChangeEvent[] | null>();
          for (const issue of found.issues) {
            let pending = changelogCache.get(issue.key);
            if (!pending) {
              pending = readChangelog(projectKey, issue.key);
              changelogCache.set(issue.key, pending);
            }
            changelogs.set(issue.key, await pending);
          }
          const history = computeSprintHistory({
            sprint,
            issues: found.issues.map(toHistoryIssue),
            changelogs,
            sprintFieldId,
            pointsFieldId: jira.storyPointsField,
            doneStatuses: jira.doneStatuses,
            statusCategories,
          });
          // Con el tope de páginas se leyeron solo algunos issues: el resultado es parcial.
          const truncated = found.warnings?.includes('JIRA_MAX_PAGES_REACHED') ?? false;
          result.push(truncated ? { ...history, historyComplete: false } : history);
        }
      }
      options.onCalls?.(calls() - startCalls);
      return result;
    },
  };
}
