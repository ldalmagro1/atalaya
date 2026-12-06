import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const MAX_ISSUES = 15;
const CHANGELOGS = 3;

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

  save('fields', await call('/rest/api/3/field'));
  save('statuses', await call(`/rest/api/3/project/${projectKey}/statuses`));
  save('boards', await call(`/rest/agile/1.0/board?projectKeyOrId=${projectKey}&maxResults=50`));
  save('sprints', await call(`/rest/agile/1.0/board/${boardId}/sprint?maxResults=50`));
  // La búsqueda es un POST, pero de solo lectura.
  const search = (await call('/rest/api/3/search/jql', {
    jql: `project = ${projectKey} ORDER BY created DESC`,
    maxResults: MAX_ISSUES,
    fields: ['*all'],
  })) as { issues?: { key: string }[] };
  save('search', search);
  for (const issue of (search.issues ?? []).slice(0, CHANGELOGS)) {
    save(`changelog-${issue.key}`, await call(`/rest/api/3/issue/${issue.key}/changelog`));
  }
  return written;
}
