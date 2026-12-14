import { z } from 'zod';
import {
  TaskIssue,
  type JiraConfig,
  type TaskIssueType,
  type TaskLink,
  type TaskQuery,
  type TaskSearchOptions,
  type TaskSearchResult,
  type TaskStatus,
  type TaskStatusCategory,
} from '@atalaya/contracts';
import { AppError } from '../lib/errors.js';
import { jiraQueryMessage, translateIssueStatus } from './errors.js';
import { adfToMarkdown } from './adf.js';
import { losesFormat } from './markdown.js';
import type { JiraRequest } from './request.js';

export const DEFAULT_MAX_PAGES = 20;
const PAGE_SIZE = 100;

export const WARNING_POINTS_NOT_CONFIGURED = 'STORY_POINTS_FIELD_NOT_CONFIGURED';
export const WARNING_MAX_PAGES = 'JIRA_MAX_PAGES_REACHED';

/** Campos que se piden a Jira; el de sprint y el de puntos se suman según la instancia. */
export const BASE_FIELDS = [
  'summary',
  'description',
  'issuetype',
  'status',
  'assignee',
  'labels',
  'parent',
  'issuelinks',
  'created',
  'updated',
  'resolutiondate',
] as const;

export const ISSUE_KEY = /^[A-Z][A-Z0-9_]*-[1-9]\d{0,9}$/;
export const SPRINT_ID = /^[1-9]\d{0,17}$/;

export const issueTypeSchema = z.looseObject({
  name: z.string().optional(),
  subtask: z.boolean().optional(),
  hierarchyLevel: z.number().optional(),
});

const statusSchema = z.looseObject({
  name: z.string(),
  statusCategory: z.looseObject({ key: z.string() }).nullish(),
});

const linkedIssueSchema = z.looseObject({
  key: z.string(),
  fields: z.looseObject({ status: statusSchema.nullish() }).nullish(),
});

const rawIssueSchema = z.looseObject({
  id: z.string(),
  key: z.string(),
  fields: z.looseObject({
    summary: z.string().nullish(),
    description: z.unknown().optional(),
    issuetype: issueTypeSchema.nullish(),
    status: statusSchema.nullish(),
    assignee: z
      .looseObject({ accountId: z.string().optional(), displayName: z.string().optional() })
      .nullish(),
    labels: z.array(z.string()).nullish(),
    parent: z
      .looseObject({
        key: z.string(),
        fields: z.looseObject({ issuetype: issueTypeSchema.nullish() }).nullish(),
      })
      .nullish(),
    issuelinks: z
      .array(
        z.looseObject({
          type: z.looseObject({ name: z.string() }),
          inwardIssue: linkedIssueSchema.optional(),
          outwardIssue: linkedIssueSchema.optional(),
        }),
      )
      .nullish(),
    created: z.string(),
    updated: z.string(),
    resolutiondate: z.string().nullish(),
  }),
});
type RawIssue = z.infer<typeof rawIssueSchema>;

const searchSchema = z.looseObject({
  issues: z.array(z.unknown()),
  nextPageToken: z.string().nullish(),
  isLast: z.boolean().optional(),
});

const fieldsSchema = z.array(
  z.looseObject({
    id: z.string(),
    name: z.string(),
    custom: z.boolean().optional(),
    schema: z.looseObject({ custom: z.string().optional() }).optional(),
  }),
);

const CATEGORIES: Record<string, TaskStatusCategory> = {
  new: 'todo',
  indeterminate: 'in_progress',
  done: 'done',
};

const TYPES: Record<string, TaskIssueType> = {
  story: 'story',
  'user story': 'story',
  historia: 'story',
  task: 'task',
  tarea: 'task',
  bug: 'bug',
  error: 'bug',
  epic: 'epic',
  épica: 'epic',
};

/** Jira da el huso sin dos puntos (`-0300`); ISO 8601 lo pide con ellos. */
export function toIso(date: string): string {
  return date.replace(/([+-]\d{2})(\d{2})$/, '$1:$2');
}

const isEpic = (type: z.infer<typeof issueTypeSchema> | null | undefined) =>
  type?.hierarchyLevel === 1 || type?.name?.toLowerCase() === 'epic';

export function translateType(
  type: z.infer<typeof issueTypeSchema> | null | undefined,
): TaskIssueType {
  if (type?.subtask) return 'subtask';
  if (isEpic(type)) return 'epic';
  return TYPES[type?.name?.toLowerCase() ?? ''] ?? 'other';
}

/** Los estados de `doneStatuses` cuentan como terminados, tengan la categoría que tengan. */
function translateStatus(
  status: z.infer<typeof statusSchema> | null | undefined,
  jira: JiraConfig,
): TaskStatus {
  const name = status?.name ?? 'Sin estado';
  const category = jira.doneStatuses.includes(name)
    ? 'done'
    : (CATEGORIES[status?.statusCategory?.key ?? ''] ?? 'todo');
  return { name, category };
}

/** Solo el tipo de vínculo de bloqueo configurado, `Relates` y `Duplicate`; el resto se descarta. */
function translateLinks(raw: RawIssue, jira: JiraConfig): TaskLink[] {
  const links: TaskLink[] = [];
  const add = (type: TaskLink['type'], other: z.infer<typeof linkedIssueSchema> | undefined) => {
    if (!other?.key) return;
    const status = other.fields?.status;
    links.push({
      type,
      key: other.key,
      ...(status?.name ? { status: translateStatus(status, jira) } : {}),
    });
  };
  for (const link of raw.fields.issuelinks ?? []) {
    const name = link.type.name;
    const { outwardIssue: outward, inwardIssue: inward } = link;
    if (name === jira.blockLinkType) {
      add('blocks', outward);
      add('is_blocked_by', inward);
    } else if (name === 'Relates') {
      add('relates', outward);
      add('relates', inward);
    } else if (name === 'Duplicate') {
      add('duplicates', outward);
      add('is_duplicated_by', inward);
    }
  }
  return links;
}

function translateSprintIds(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const ids = value.flatMap((sprint) => {
    const id = (sprint as { id?: unknown } | null)?.id;
    return typeof id === 'number' || typeof id === 'string' ? [String(id)] : [];
  });
  return [...new Set(ids)];
}

interface Translation {
  baseUrl: string;
  jira: JiraConfig;
  sprintField: string | null;
}

export function translateIssue(rawValue: unknown, ctx: Translation): TaskIssue {
  const parsed = rawIssueSchema.safeParse(rawValue);
  if (!parsed.success) {
    throw new AppError('JIRA_UNAVAILABLE', 'Jira respondió con un formato inesperado.', 502);
  }
  const raw = parsed.data;
  const { fields } = raw;
  const { jira } = ctx;
  const description =
    typeof fields.description === 'string' ? fields.description : adfToMarkdown(fields.description);
  const points = jira.storyPointsField ? (fields[jira.storyPointsField] as unknown) : null;
  const parentIsEpic = isEpic(fields.parent?.fields?.issuetype);
  const issue = {
    key: raw.key,
    id: raw.id,
    url: `${ctx.baseUrl}/browse/${encodeURIComponent(raw.key)}`,
    summary: fields.summary ?? '',
    description,
    ...(typeof fields.description !== 'string' && losesFormat(fields.description)
      ? { descriptionLocked: true }
      : {}),
    type: translateType(fields.issuetype),
    status: translateStatus(fields.status, jira),
    points: typeof points === 'number' && Number.isFinite(points) && points >= 0 ? points : null,
    assignee: fields.assignee?.accountId
      ? { id: fields.assignee.accountId, name: fields.assignee.displayName ?? '' }
      : null,
    epicKey: parentIsEpic ? (fields.parent?.key ?? null) : null,
    parentKey: fields.parent && !parentIsEpic ? fields.parent.key : null,
    labels: fields.labels ?? [],
    sprintIds: ctx.sprintField ? translateSprintIds(fields[ctx.sprintField]) : [],
    links: translateLinks(raw, jira),
    createdAt: toIso(fields.created),
    updatedAt: toIso(fields.updated),
    resolvedAt: fields.resolutiondate ? toIso(fields.resolutiondate) : null,
  };
  const valid = TaskIssue.safeParse(issue);
  if (!valid.success) {
    throw new AppError('JIRA_UNAVAILABLE', 'Jira respondió con un formato inesperado.', 502);
  }
  return valid.data;
}

const quote = (text: string) => `"${text.replace(/[\\"]/g, '\\$&')}"`;

/** Traduce la consulta neutral a JQL. Todo valor se valida o se escapa; siempre acota al proyecto. */
export function buildJql(projectKey: string, query: TaskQuery): string {
  const clauses = [`project = ${quote(projectKey)}`];
  if (query.scope === 'backlog') {
    clauses.push('statusCategory != Done', '(sprint is EMPTY OR sprint not in openSprints())');
  } else if (query.scope === 'sprint') {
    if (!query.sprintId || !SPRINT_ID.test(query.sprintId)) {
      throw new AppError('JIRA_QUERY_INVALID', 'El id del sprint no es válido.', 400);
    }
    clauses.push(`sprint = ${query.sprintId}`);
  } else if (query.scope === 'keys') {
    const keys = query.keys ?? [];
    if (keys.length === 0 || !keys.every((key) => ISSUE_KEY.test(key))) {
      throw new AppError('JIRA_QUERY_INVALID', 'Alguna clave de issue no es válida.', 400);
    }
    clauses.push(`key in (${keys.join(', ')})`);
  }
  if (query.text) clauses.push(`text ~ ${quote(query.text)}`);
  return `${clauses.join(' AND ')} ORDER BY Rank ASC`;
}

export interface IssueReaderOptions {
  request: JiraRequest;
  baseUrl: string;
  maxPages: number;
}

export interface IssueReader {
  searchIssues(
    jira: JiraConfig,
    query: TaskQuery,
    options?: TaskSearchOptions,
  ): Promise<TaskSearchResult>;
  getIssue(jira: JiraConfig, key: string): Promise<TaskIssue>;
  /** Id del campo de sprint de la instancia (`null` si no lo hay); se detecta una vez. */
  getSprintFieldId(projectKey: string): Promise<string | null>;
}

export function createIssueReader({ request, baseUrl, maxPages }: IssueReaderOptions): IssueReader {
  let sprintField: Promise<string | null> | null = null;

  /** El id del campo de sprint cambia en cada instancia: se lo reconoce una vez y se recuerda. */
  function findSprintField(projectKey: string): Promise<string | null> {
    sprintField ??= loadSprintField(projectKey).catch((error: unknown) => {
      sprintField = null;
      throw error;
    });
    return sprintField;
  }

  /** Igual que las demás lecturas: reintenta los 429 y traduce los errores de issues. */
  async function loadSprintField(projectKey: string): Promise<string | null> {
    const res = await request.send('/rest/api/3/field', projectKey, { retry: true });
    if (!res.ok) throw await failure(res, projectKey);
    const parsed = fieldsSchema.safeParse(await json(res, projectKey));
    if (!parsed.success) {
      throw new AppError('JIRA_UNAVAILABLE', 'Jira respondió con un formato inesperado.', 502);
    }
    const field = parsed.data.find(
      (candidate) =>
        candidate.schema?.custom === 'com.pyxis.greenhopper.jira:gh-sprint' ||
        (candidate.custom === true && candidate.name.trim().toLowerCase() === 'sprint'),
    );
    return field?.id ?? null;
  }

  const fieldList = (jira: JiraConfig, sprint: string | null) => [
    ...BASE_FIELDS,
    ...(sprint ? [sprint] : []),
    ...(jira.storyPointsField ? [jira.storyPointsField] : []),
  ];

  async function failure(res: Response, projectKey: string, issueKey?: string): Promise<AppError> {
    const jiraMessage = res.status === 400 ? await jiraQueryMessage(res) : undefined;
    return translateIssueStatus(res.status, projectKey, { issueKey, jiraMessage });
  }

  async function json(res: Response, projectKey: string): Promise<unknown> {
    try {
      return await res.json();
    } catch {
      throw request.error(null, projectKey);
    }
  }

  return {
    getSprintFieldId: findSprintField,

    async searchIssues(jira, query, options = {}) {
      const projectKey = jira.projectKey;
      const jql = buildJql(projectKey, query);
      const sprint = await findSprintField(projectKey);
      const ctx: Translation = { baseUrl, jira, sprintField: sprint };
      const fields = fieldList(jira, sprint);
      const limit = options.maxResults ?? Infinity;
      const issues: TaskIssue[] = [];
      const warnings: string[] = [];
      if (!jira.storyPointsField) warnings.push(WARNING_POINTS_NOT_CONFIGURED);
      let token: string | undefined;
      for (let page = 0; ; page += 1) {
        if (page >= maxPages) {
          warnings.push(WARNING_MAX_PAGES);
          break;
        }
        const body = {
          jql,
          fields,
          maxResults: Math.min(PAGE_SIZE, limit - issues.length),
          ...(token ? { nextPageToken: token } : {}),
        };
        const res = await request.send('/rest/api/3/search/jql', projectKey, { body, retry: true });
        if (!res.ok) throw await failure(res, projectKey);
        const parsed = searchSchema.safeParse(await json(res, projectKey));
        if (!parsed.success) {
          throw new AppError('JIRA_UNAVAILABLE', 'Jira respondió con un formato inesperado.', 502);
        }
        for (const raw of parsed.data.issues) issues.push(translateIssue(raw, ctx));
        token = parsed.data.nextPageToken ?? undefined;
        if (!token || parsed.data.isLast === true || issues.length >= limit) break;
      }
      return { issues: issues.slice(0, limit), ...(warnings.length ? { warnings } : {}) };
    },

    async getIssue(jira, key) {
      const projectKey = jira.projectKey;
      // Solo issues del proyecto vinculado, igual que `searchIssues`.
      if (!ISSUE_KEY.test(key) || !key.startsWith(`${projectKey}-`)) {
        throw translateIssueStatus(404, projectKey, { issueKey: key });
      }
      const sprint = await findSprintField(projectKey);
      const query = new URLSearchParams({ fields: fieldList(jira, sprint).join(',') });
      const path = `/rest/api/3/issue/${encodeURIComponent(key)}?${query}`;
      const res = await request.send(path, projectKey, { retry: true });
      if (!res.ok) throw await failure(res, projectKey, key);
      return translateIssue(await json(res, projectKey), { baseUrl, jira, sprintField: sprint });
    },
  };
}
