import { z } from 'zod';
import type {
  JiraConfig,
  TaskIssue,
  TaskIssueChanges,
  TaskIssueDraft,
  TaskLink,
  TaskLinkType,
} from '@atalaya/contracts';
import { AppError } from '../lib/errors.js';
import { JiraAuthError } from './auth.js';
import { IssueCreatedError, jiraQueryMessage, translateWriteStatus } from './errors.js';
import { ISSUE_KEY, SPRINT_ID, translateType, type IssueReader } from './issues.js';
import { markdownToSafeAdf } from './markdown.js';
import type { JiraRequest, SendOptions } from './request.js';

/** Tope de issues por pedido a la API Agile. */
export const MAX_KEYS_PER_MOVE = 50;

/** Operaciones de escritura de `TaskProvider` sobre Jira; reciben la configuración ya validada. */
export interface IssueWriter {
  createIssue(jira: JiraConfig, draft: TaskIssueDraft): Promise<TaskIssue>;
  updateIssue(jira: JiraConfig, key: string, changes: TaskIssueChanges): Promise<void>;
  createLink(jira: JiraConfig, key: string, link: TaskLink): Promise<void>;
  deleteLink(jira: JiraConfig, key: string, link: TaskLink): Promise<void>;
  moveIssuesToSprint(jira: JiraConfig, sprintId: string, keys: string[]): Promise<void>;
  moveIssuesToBacklog(jira: JiraConfig, keys: string[]): Promise<void>;
  transitionIssue(jira: JiraConfig, key: string, statusName: string): Promise<void>;
}

export interface IssueWriterOptions {
  request: JiraRequest;
  issues: IssueReader;
}

const createdSchema = z.looseObject({ key: z.string() });
const issueTypesSchema = z.looseObject({
  issueTypes: z.array(
    z.looseObject({
      id: z.string(),
      name: z.string().optional(),
      subtask: z.boolean().optional(),
      hierarchyLevel: z.number().optional(),
    }),
  ),
});
const issueLinksSchema = z.looseObject({
  fields: z.looseObject({
    issuelinks: z
      .array(
        z.looseObject({
          id: z.string(),
          type: z.looseObject({ name: z.string() }),
          inwardIssue: z.looseObject({ key: z.string() }).optional(),
          outwardIssue: z.looseObject({ key: z.string() }).optional(),
        }),
      )
      .optional(),
  }),
});
const transitionsSchema = z.looseObject({
  transitions: z.array(
    z.looseObject({
      id: z.string(),
      to: z.looseObject({ name: z.string() }).optional(),
    }),
  ),
});

/**
 * Cómo se escribe cada tipo de vínculo, visto desde el issue de origen. `outward`: el origen
 * «es el sujeto» (bloquea, duplica); `inward`: el otro lo es (está bloqueado por, es duplicado
 * por); `either`: sin dirección. Se corresponde con lo que lee `translateLinks`.
 */
function linkShape(
  jira: JiraConfig,
  type: TaskLinkType,
): { name: string; direction: 'outward' | 'inward' | 'either' } {
  switch (type) {
    case 'blocks':
      return { name: jira.blockLinkType, direction: 'outward' };
    case 'is_blocked_by':
      return { name: jira.blockLinkType, direction: 'inward' };
    case 'relates':
      return { name: 'Relates', direction: 'either' };
    case 'duplicates':
      return { name: 'Duplicate', direction: 'outward' };
    case 'is_duplicated_by':
      return { name: 'Duplicate', direction: 'inward' };
  }
}

const invalid = (message: string) => new AppError('JIRA_WRITE_INVALID', message, 400);

export function createIssueWriter({ request, issues }: IssueWriterOptions): IssueWriter {
  /** Un pedido de escritura: sin reintentos, y cualquier fallo se traduce como de escritura. */
  async function call(
    jira: JiraConfig,
    path: string,
    options: SendOptions,
    issueKey?: string,
  ): Promise<Response> {
    let res: Response;
    try {
      res = await request.send(path, jira.projectKey, options);
    } catch (error) {
      if (error instanceof JiraAuthError) throw error;
      throw translateWriteStatus(null, jira.projectKey);
    }
    if (!res.ok) {
      const jiraMessage = res.status === 400 ? await jiraQueryMessage(res) : undefined;
      throw translateWriteStatus(res.status, jira.projectKey, { issueKey, jiraMessage });
    }
    return res;
  }

  async function read<T>(
    jira: JiraConfig,
    path: string,
    schema: z.ZodType<T>,
    issueKey?: string,
  ): Promise<T> {
    let res: Response;
    try {
      res = await call(jira, path, {}, issueKey);
    } catch (error) {
      // Una lectura que falla no escribió nada: no es un fallo «sin confirmar».
      if (error instanceof AppError && error.code === 'JIRA_WRITE_UNCONFIRMED') {
        throw new AppError(
          'JIRA_UNAVAILABLE',
          'No se pudo leer de Jira. Reintente más tarde.',
          502,
        );
      }
      throw error;
    }
    const parsed = schema.safeParse(await res.json().catch(() => null));
    if (!parsed.success) {
      throw new AppError('JIRA_UNAVAILABLE', 'Jira respondió con un formato inesperado.', 502);
    }
    return parsed.data;
  }

  /** Solo issues del proyecto vinculado, como en la lectura. */
  function ownKey(jira: JiraConfig, key: string): string {
    if (!ISSUE_KEY.test(key) || !key.startsWith(`${jira.projectKey}-`)) {
      throw translateWriteStatus(404, jira.projectKey, { issueKey: key });
    }
    return key;
  }

  function ownKeys(jira: JiraConfig, keys: string[]): string[] {
    if (keys.length === 0 || keys.length > MAX_KEYS_PER_MOVE) {
      throw invalid(`Se pueden mover de 1 a ${MAX_KEYS_PER_MOVE} issues por vez.`);
    }
    return keys.map((key) => ownKey(jira, key));
  }

  /** Campos editables en la forma de la API; la descripción pasa de Markdown a ADF seguro. */
  function toFields(jira: JiraConfig, changes: TaskIssueChanges): Record<string, unknown> {
    const fields: Record<string, unknown> = {};
    if (changes.summary !== undefined) fields.summary = changes.summary;
    if (changes.description !== undefined) {
      fields.description =
        changes.description === null ? null : markdownToSafeAdf(changes.description);
    }
    if (changes.points !== undefined) {
      if (!jira.storyPointsField) {
        throw invalid('El repositorio no tiene configurado el campo de puntos de Jira.');
      }
      fields[jira.storyPointsField] = changes.points;
    }
    if (changes.assigneeId !== undefined) {
      fields.assignee = changes.assigneeId === null ? null : { accountId: changes.assigneeId };
    }
    if (changes.labels !== undefined) {
      if (changes.labels.some((label) => /\s/.test(label))) {
        throw invalid('Las etiquetas de Jira no pueden llevar espacios.');
      }
      fields.labels = changes.labels;
    }
    return fields;
  }

  async function findLinkEntries(jira: JiraConfig, key: string) {
    const path = `/rest/api/3/issue/${encodeURIComponent(key)}?fields=issuelinks`;
    const found = await read(jira, path, issueLinksSchema, key);
    return found.fields.issuelinks ?? [];
  }

  /** ¿Es esta entrada del issue `key` el vínculo `link`? Mira el sentido desde `key`. */
  function matches(
    entry: Awaited<ReturnType<typeof findLinkEntries>>[number],
    shape: ReturnType<typeof linkShape>,
    otherKey: string,
  ): boolean {
    if (entry.type.name !== shape.name) return false;
    const outward = entry.outwardIssue?.key === otherKey;
    const inward = entry.inwardIssue?.key === otherKey;
    if (shape.direction === 'outward') return outward;
    if (shape.direction === 'inward') return inward;
    return outward || inward;
  }

  function otherKeyOf(link: TaskLink): string {
    if (!ISSUE_KEY.test(link.key)) throw translateWriteStatus(404, '', { issueKey: link.key });
    return link.key;
  }

  return {
    async createIssue(jira, draft) {
      const projectKey = jira.projectKey;
      const types = await read(
        jira,
        `/rest/api/3/issue/createmeta/${encodeURIComponent(projectKey)}/issuetypes`,
        issueTypesSchema,
      );
      const type = types.issueTypes.find(
        (candidate) => translateType(candidate) === draft.type && draft.type !== 'other',
      );
      if (!type) {
        throw invalid(`El proyecto ${projectKey} no tiene un tipo de issue «${draft.type}».`);
      }
      const { parentKey, summary, description, labels, points, assigneeId } = draft;
      const fields = toFields(jira, { summary, description, labels, points, assigneeId });
      if (fields.description === null) delete fields.description;
      const body = {
        fields: {
          ...fields,
          project: { key: projectKey },
          issuetype: { id: type.id },
          ...(parentKey ? { parent: { key: ownKey(jira, parentKey) } } : {}),
        },
      };
      const res = await call(jira, '/rest/api/3/issue', { method: 'POST', body });
      const created = createdSchema.safeParse(await res.json().catch(() => null));
      if (!created.success || !ISSUE_KEY.test(created.data.key)) {
        throw new AppError(
          'JIRA_WRITE_UNCONFIRMED',
          'Jira respondió con un formato inesperado al crear el issue. Revise el proyecto antes de reintentar.',
          502,
        );
      }
      try {
        return await issues.getIssue(jira, created.data.key);
      } catch {
        // El issue existe: quien llama debe saberlo para no crear un duplicado al reintentar.
        throw new IssueCreatedError(
          created.data.key,
          `El issue ${created.data.key} se creó en Jira, pero no se pudo leer después.`,
        );
      }
    },

    async updateIssue(jira, key, changes) {
      ownKey(jira, key);
      const fields = toFields(jira, changes);
      if (Object.keys(fields).length === 0) return;
      const path = `/rest/api/3/issue/${encodeURIComponent(key)}`;
      await call(jira, path, { method: 'PUT', body: { fields } }, key);
    },

    async createLink(jira, key, link) {
      ownKey(jira, key);
      const other = otherKeyOf(link);
      const shape = linkShape(jira, link.type);
      // `inwardIssue` es el origen del vínculo y `outwardIssue` su destino; en un vínculo «es
      // bloqueado por» se invierten (probado contra Jira real, ATAL-49). Igual se lee el vínculo
      // recién creado: si una instancia lo interpretara al revés, falla en lugar de dejarlo mal.
      const [from, to] = shape.direction === 'inward' ? [other, key] : [key, other];
      const body = {
        type: { name: shape.name },
        inwardIssue: { key: from },
        outwardIssue: { key: to },
      };
      const existing = new Set((await findLinkEntries(jira, key)).map((entry) => entry.id));
      await call(jira, '/rest/api/3/issueLink', { method: 'POST', body }, key);
      const entries = await findLinkEntries(jira, key);
      if (!entries.some((entry) => matches(entry, shape, other))) {
        // Quedó al revés: se borra lo recién creado para no dejar un vínculo mal puesto.
        const wrong = entries.filter(
          (entry) =>
            !existing.has(entry.id) &&
            entry.type.name === shape.name &&
            (entry.outwardIssue?.key === other || entry.inwardIssue?.key === other) &&
            /^\d+$/.test(entry.id),
        );
        let removed = wrong.length > 0;
        for (const entry of wrong) {
          try {
            await call(jira, `/rest/api/3/issueLink/${entry.id}`, { method: 'DELETE' }, key);
          } catch {
            removed = false;
          }
        }
        throw new AppError(
          'JIRA_UNAVAILABLE',
          removed
            ? `Jira creó el vínculo entre ${key} y ${other} en el sentido contrario; se borró y no quedó nada. Revise el tipo de vínculo.`
            : `Jira creó el vínculo entre ${key} y ${other} en el sentido contrario y no se pudo borrar. Revíselo en Jira.`,
          502,
        );
      }
    },

    async deleteLink(jira, key, link) {
      ownKey(jira, key);
      const other = otherKeyOf(link);
      const shape = linkShape(jira, link.type);
      const entry = (await findLinkEntries(jira, key)).find((candidate) =>
        matches(candidate, shape, other),
      );
      if (!entry) {
        throw new AppError(
          'JIRA_LINK_NOT_FOUND',
          `${key} no tiene ese vínculo con ${other} en Jira.`,
          404,
        );
      }
      if (!/^\d+$/.test(entry.id)) {
        throw new AppError('JIRA_UNAVAILABLE', 'Jira respondió con un formato inesperado.', 502);
      }
      await call(jira, `/rest/api/3/issueLink/${entry.id}`, { method: 'DELETE' }, key);
    },

    async moveIssuesToSprint(jira, sprintId, keys) {
      if (!SPRINT_ID.test(sprintId)) throw translateWriteStatus(404, jira.projectKey);
      const body = { issues: ownKeys(jira, keys) };
      await call(jira, `/rest/agile/1.0/sprint/${sprintId}/issue`, { method: 'POST', body });
    },

    async moveIssuesToBacklog(jira, keys) {
      const body = { issues: ownKeys(jira, keys) };
      await call(jira, '/rest/agile/1.0/backlog/issue', { method: 'POST', body });
    },

    async transitionIssue(jira, key, statusName) {
      ownKey(jira, key);
      const path = `/rest/api/3/issue/${encodeURIComponent(key)}/transitions`;
      const { transitions } = await read(jira, path, transitionsSchema, key);
      const wanted = statusName.trim().toLowerCase();
      const transition = transitions.find(
        (candidate) => candidate.to?.name.toLowerCase() === wanted,
      );
      if (!transition) {
        throw new AppError(
          'JIRA_TRANSITION_NOT_AVAILABLE',
          `${key} no puede pasar a «${statusName}» desde su estado actual.`,
          409,
        );
      }
      await call(jira, path, { method: 'POST', body: { transition: { id: transition.id } } }, key);
    },
  };
}
