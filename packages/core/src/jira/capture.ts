import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { BASE_FIELDS } from './issues.js';

const MAX_ISSUES = 15;
const CHANGELOGS = 3;
/** Igual que la regla del gateway para `JIRA_BASE_URL`: las credenciales no van a otro sitio. */
const SITE_URL = /^https:\/\/[a-z0-9-]+\.atlassian\.net$/;
const ISSUE_KEY = /^[A-Z][A-Z0-9_]*-[1-9]\d{0,9}$/;
const SPRINT_FIELD_TYPE = 'com.pyxis.greenhopper.jira:gh-sprint';
const POINTS_FIELD_NAME = 'story point estimate';

interface RawField {
  id?: unknown;
  name?: unknown;
  custom?: unknown;
  schema?: { custom?: unknown } | null;
}

/** Los campos personalizados que lee el adaptador: sprint y puntos, reconocidos como él. */
function customFields(fields: unknown): string[] {
  if (!Array.isArray(fields)) return [];
  const found = (fields as RawField[]).filter(
    (field) =>
      typeof field.id === 'string' &&
      /^customfield_\d+$/.test(field.id) &&
      (field.schema?.custom === SPRINT_FIELD_TYPE ||
        (field.custom === true &&
          typeof field.name === 'string' &&
          ['sprint', POINTS_FIELD_NAME].includes(field.name.trim().toLowerCase()))),
  );
  return found.map((field) => field.id as string);
}

export interface CaptureOptions {
  /** `https://<sitio>.atlassian.net`, sin barra final. */
  baseUrl: string;
  email: string;
  apiToken: string;
  projectKey: string;
  boardId: string;
  /** Carpeta donde se guardan las respuestas, una por archivo `.json`. */
  outDir: string;
  /** Para los tests; por defecto, `fetch` de Node. */
  fetchFn?: (url: string, init: RequestInit) => Promise<Response>;
}

/**
 * Graba respuestas reales de Jira (solo lecturas) para armar los fixtures de los tests: campos,
 * estados, tableros, sprints, una búsqueda y el historial de los primeros issues. Lo que graba
 * trae datos reales: hay que anonimizarlo (`scripts/anonymize-jira-fixture.ts`) antes de
 * copiarlo al repositorio. Las credenciales solo van en la cabecera; nunca se guardan ni se
 * copian a los errores. Devuelve los nombres de los archivos escritos.
 */
export async function captureJiraFixtures(options: CaptureOptions): Promise<string[]> {
  const { baseUrl, email, apiToken, projectKey, boardId, outDir, fetchFn = fetch } = options;
  if (!/^[A-Z][A-Z0-9_]{1,9}$/.test(projectKey) || !/^[1-9]\d{0,17}$/.test(boardId)) {
    throw new Error('El proyecto o el tablero no tienen un formato válido.');
  }
  if (!SITE_URL.test(baseUrl)) {
    throw new Error('La URL de Jira debe tener la forma https://<sitio>.atlassian.net.');
  }
  const authorization = `Basic ${Buffer.from(`${email}:${apiToken}`).toString('base64')}`;

  async function call(path: string, body?: unknown): Promise<unknown> {
    const response = await fetchFn(`${baseUrl}${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: {
        Authorization: authorization,
        Accept: 'application/json',
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      redirect: 'error',
    });
    if (!response.ok) throw new Error(`Jira respondió ${response.status} en ${path.split('?')[0]}`);
    return response.json();
  }

  mkdirSync(outDir, { recursive: true });
  const written: string[] = [];
  const save = (name: string, value: unknown) => {
    writeFileSync(join(outDir, `${name}.json`), `${JSON.stringify(value, null, 2)}\n`);
    written.push(`${name}.json`);
  };

  const fields = await call('/rest/api/3/field');
  save('fields', fields);
  save('statuses', await call(`/rest/api/3/project/${projectKey}/statuses`));
  save('boards', await call(`/rest/agile/1.0/board?projectKeyOrId=${projectKey}&maxResults=50`));
  save('sprints', await call(`/rest/agile/1.0/board/${boardId}/sprint?maxResults=50`));
  // La búsqueda es un POST, pero de solo lectura.
  const search = (await call('/rest/api/3/search/jql', {
    jql: `project = ${projectKey} ORDER BY created DESC`,
    maxResults: MAX_ISSUES,
    // Solo lo que lee el adaptador: no se bajan comentarios, adjuntos ni campos de texto libre.
    fields: [...BASE_FIELDS, ...customFields(fields)],
  })) as { issues?: { key: string }[] };
  save('search', search);
  for (const issue of (search.issues ?? []).slice(0, CHANGELOGS)) {
    // La clave viene de la respuesta: va a una ruta y a un nombre de archivo.
    if (typeof issue.key !== 'string' || !ISSUE_KEY.test(issue.key)) {
      throw new Error('Jira devolvió un issue con una clave inesperada.');
    }
    const path = `/rest/api/3/issue/${encodeURIComponent(issue.key)}/changelog`;
    save(`changelog-${issue.key}`, await call(path));
  }
  return written;
}
