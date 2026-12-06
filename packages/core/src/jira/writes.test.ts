import { describe, expect, it, vi } from 'vitest';
import { defaultJiraConfig, defaultRepoConfig, JiraConfig } from '@atalaya/contracts';
import { AppError } from '../lib/errors.js';
import { IssueCreatedError } from './errors.js';
import { createJiraProvider, type JiraFetch } from './client.js';
import { MAX_KEYS_PER_MOVE } from './writes.js';

/** Escrituras con un cliente falso: se comprueba método, ruta y cuerpo; sin red. */

const TOKEN = 'jira_token_SECRETO_DE_PRUEBA_123456';
const BASE = 'https://ejemplo.atlassian.net';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const noContent = () => new Response(null, { status: 204 });

const config = {
  ...defaultRepoConfig(),
  jira: JiraConfig.parse({
    ...defaultJiraConfig('DEMO'),
    storyPointsField: 'customfield_10016',
    writeEnabled: true,
  }),
};

const rawIssue = (key: string) => ({
  id: '10001',
  key,
  fields: {
    summary: 'Historia creada',
    issuetype: { name: 'Story' },
    status: { name: 'To Do', statusCategory: { key: 'new' } },
    created: '2026-12-06T10:00:00.000-0300',
    updated: '2026-12-06T10:00:00.000-0300',
  },
});

interface Call {
  method: string;
  path: string;
  body: unknown;
}

type Handler = (call: Call) => Response | Promise<Response>;

/** Rutas por `MÉTODO /ruta`; lo que no está responde 404. Guarda cada pedido en `calls`. */
function fakeJira(routes: Record<string, Handler> = {}) {
  const calls: Call[] = [];
  const fetchFn = vi.fn<JiraFetch>(async (url, init) => {
    const parsed = new URL(url);
    const call: Call = {
      method: init.method ?? 'GET',
      path: parsed.pathname,
      body: typeof init.body === 'string' ? JSON.parse(init.body) : undefined,
    };
    calls.push(call);
    if (parsed.pathname === '/rest/api/3/field') return json([]);
    return (await routes[`${call.method} ${call.path}`]?.(call)) ?? json({}, 404);
  });
  const jira = createJiraProvider({
    baseUrl: BASE,
    email: 'persona@ejemplo.test',
    apiToken: TOKEN,
    fetchFn,
  });
  const writes = () => calls.filter((call) => call.method !== 'GET');
  return { jira, fetchFn, calls, writes };
}

async function errorOf(promise: Promise<unknown>): Promise<AppError> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof AppError) return error;
  }
  throw new Error('se esperaba un AppError');
}

describe('updateIssue', () => {
  it('escribe los campos con la forma de la API, la descripción en ADF', async () => {
    const { jira, calls } = fakeJira({ 'PUT /rest/api/3/issue/DEMO-1': noContent });
    await jira.updateIssue(config, 'DEMO-1', {
      summary: 'Título nuevo',
      description: 'Texto **claro**',
      points: 5,
      assigneeId: 'u1',
      labels: ['a', 'b'],
    });
    const put = calls.find((call) => call.method === 'PUT')!;
    expect(put.body).toMatchObject({
      fields: {
        summary: 'Título nuevo',
        customfield_10016: 5,
        assignee: { accountId: 'u1' },
        labels: ['a', 'b'],
        description: { version: 1, type: 'doc' },
      },
    });
    expect(JSON.stringify(put.body)).toContain('"marks":[{"type":"strong"}]');
  });

  it('null y vacío limpian el responsable, los puntos y la descripción', async () => {
    const { jira, calls } = fakeJira({ 'PUT /rest/api/3/issue/DEMO-1': noContent });
    await jira.updateIssue(config, 'DEMO-1', { assigneeId: null, points: null, description: '' });
    expect(calls[0]!.body).toEqual({
      fields: { assignee: null, customfield_10016: null, description: null },
    });
  });

  it('sin cambios no llama a Jira', async () => {
    const { jira, fetchFn } = fakeJira();
    await jira.updateIssue(config, 'DEMO-1', {});
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it.each([
    ['puntos sin campo configurado', 'DEMO-1', { points: 3 }, 'JIRA_WRITE_INVALID', true],
    ['etiqueta con espacios', 'DEMO-1', { labels: ['dos palabras'] }, 'JIRA_WRITE_INVALID', false],
    ['issue de otro proyecto', 'OTRO-1', { summary: 'x' }, 'JIRA_ISSUE_NOT_FOUND', false],
    ['clave mal formada', 'DEMO-1/../x', { summary: 'x' }, 'JIRA_ISSUE_NOT_FOUND', false],
  ])('rechaza %s sin llamar a Jira', async (_name, key, changes, code, withoutField) => {
    const { jira, fetchFn } = fakeJira();
    const target = withoutField ? { ...config, jira: defaultJiraConfig('DEMO') } : config;
    expect((await errorOf(jira.updateIssue(target, key, changes))).code).toBe(code);
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('sin proyecto vinculado: JIRA_NOT_LINKED', async () => {
    const { jira, fetchFn } = fakeJira();
    const error = await errorOf(jira.updateIssue(defaultRepoConfig(), 'DEMO-1', { summary: 'x' }));
    expect(error.code).toBe('JIRA_NOT_LINKED');
    expect(fetchFn).not.toHaveBeenCalled();
  });
});

describe('createIssue', () => {
  const types = {
    issueTypes: [
      { id: '1', name: 'Tarea' },
      { id: '2', name: 'Historia' },
      { id: '3', name: 'Subtarea', subtask: true },
    ],
  };
  const routes = (key = 'DEMO-9'): Record<string, Handler> => ({
    'GET /rest/api/3/issue/createmeta/DEMO/issuetypes': () => json(types),
    'POST /rest/api/3/issue': () => json({ id: '10001', key, self: 'x' }),
    [`GET /rest/api/3/issue/${key}`]: () => json(rawIssue(key)),
  });

  it('elige el tipo del proyecto por su equivalente, crea y devuelve el issue leído', async () => {
    const { jira, writes } = fakeJira(routes());
    const issue = await jira.createIssue(config, {
      type: 'story',
      summary: 'Historia creada',
      description: 'Detalle',
      labels: ['x'],
      points: 2,
      parentKey: 'DEMO-5',
    });
    expect(issue.key).toBe('DEMO-9');
    expect(writes()).toHaveLength(1);
    expect(writes()[0]!.body).toMatchObject({
      fields: {
        project: { key: 'DEMO' },
        issuetype: { id: '2' },
        summary: 'Historia creada',
        labels: ['x'],
        customfield_10016: 2,
        parent: { key: 'DEMO-5' },
        description: { type: 'doc' },
      },
    });
  });

  it('sin descripción no manda el campo', async () => {
    const { jira, writes } = fakeJira(routes());
    await jira.createIssue(config, { type: 'task', summary: 'Solo título', description: null });
    const fields = (writes()[0]!.body as { fields: Record<string, unknown> }).fields;
    expect(fields).not.toHaveProperty('description');
    expect(fields.issuetype).toEqual({ id: '1' });
  });

  it('un tipo que el proyecto no tiene falla sin crear nada', async () => {
    const { jira, writes } = fakeJira(routes());
    const error = await errorOf(jira.createIssue(config, { type: 'bug', summary: 'x' }));
    expect(error.code).toBe('JIRA_WRITE_INVALID');
    expect(writes()).toHaveLength(0);
  });

  it('si no se puede leer el issue creado, el error dice cuál se creó', async () => {
    const { jira } = fakeJira({
      ...routes(),
      'GET /rest/api/3/issue/DEMO-9': () => json({}, 500),
    });
    const error = await errorOf(jira.createIssue(config, { type: 'task', summary: 'x' }));
    expect(error.code).toBe('JIRA_UNAVAILABLE');
    expect(error.message).toContain('DEMO-9');
    // La clave viaja tipada, no solo en el texto, para no perder el rastro ni duplicar.
    expect(error).toBeInstanceOf(IssueCreatedError);
    expect((error as IssueCreatedError).createdKey).toBe('DEMO-9');
  });

  it('un padre de otro proyecto se rechaza antes de crear', async () => {
    const { jira, writes } = fakeJira(routes());
    const error = await errorOf(
      jira.createIssue(config, { type: 'task', summary: 'x', parentKey: 'OTRO-1' }),
    );
    expect(error.code).toBe('JIRA_ISSUE_NOT_FOUND');
    expect(writes()).toHaveLength(0);
  });
});

describe('vínculos', () => {
  /** Entradas de `issuelinks` que Jira devolvería para DEMO-1. */
  const links = (entries: unknown[]): Record<string, Handler> => ({
    'POST /rest/api/3/issueLink': noContent,
    'GET /rest/api/3/issue/DEMO-1': () => json({ fields: { issuelinks: entries } }),
  });
  const blocksDemo2 = {
    id: '501',
    type: { name: 'Blocks' },
    outwardIssue: { key: 'DEMO-2' },
  };

  it.each([
    ['blocks', 'Blocks', 'DEMO-1', 'DEMO-2'],
    ['is_blocked_by', 'Blocks', 'DEMO-2', 'DEMO-1'],
    ['duplicates', 'Duplicate', 'DEMO-1', 'DEMO-2'],
    ['is_duplicated_by', 'Duplicate', 'DEMO-2', 'DEMO-1'],
    ['relates', 'Relates', 'DEMO-1', 'DEMO-2'],
  ] as const)('crea un vínculo «%s» con el tipo %s', async (type, name, inward, outward) => {
    const view = {
      id: '1',
      type: { name },
      ...(type === 'blocks' || type === 'duplicates' || type === 'relates'
        ? { outwardIssue: { key: 'DEMO-2' } }
        : { inwardIssue: { key: 'DEMO-2' } }),
    };
    const { jira, writes } = fakeJira(links([view]));
    await jira.createLink(config, 'DEMO-1', { type, key: 'DEMO-2' });
    expect(writes()[0]).toMatchObject({
      method: 'POST',
      path: '/rest/api/3/issueLink',
      body: { type: { name }, inwardIssue: { key: inward }, outwardIssue: { key: outward } },
    });
  });

  it('usa el tipo de vínculo de bloqueo configurado', async () => {
    const custom = {
      ...config,
      jira: JiraConfig.parse({ projectKey: 'DEMO', blockLinkType: 'Bloquea' }),
    };
    const view = { id: '1', type: { name: 'Bloquea' }, outwardIssue: { key: 'DEMO-2' } };
    const { jira, writes } = fakeJira(links([view]));
    await jira.createLink(custom, 'DEMO-1', { type: 'blocks', key: 'DEMO-2' });
    expect(writes()[0]!.body).toMatchObject({ type: { name: 'Bloquea' } });
  });

  describe('vínculo creado en sentido contrario', () => {
    const reversed = { id: '700', type: { name: 'Blocks' }, inwardIssue: { key: 'DEMO-2' } };
    /** Antes del POST no hay vínculos; después, solo el que quedó al revés. */
    const reversedAfterPost = (remove: Handler): Record<string, Handler> => {
      let created = false;
      return {
        'POST /rest/api/3/issueLink': () => {
          created = true;
          return noContent();
        },
        'GET /rest/api/3/issue/DEMO-1': () =>
          json({ fields: { issuelinks: created ? [reversed] : [] } }),
        'DELETE /rest/api/3/issueLink/700': remove,
      };
    };

    it('falla y borra lo recién creado para no dejarlo mal puesto', async () => {
      const { jira, writes } = fakeJira(reversedAfterPost(noContent));
      const error = await errorOf(
        jira.createLink(config, 'DEMO-1', { type: 'blocks', key: 'DEMO-2' }),
      );
      expect(error.message).toContain('sentido contrario');
      expect(error.message).toContain('se borró');
      expect(writes().map((call) => `${call.method} ${call.path}`)).toEqual([
        'POST /rest/api/3/issueLink',
        'DELETE /rest/api/3/issueLink/700',
      ]);
    });

    it('si tampoco se puede borrar, lo dice para que se revise en Jira', async () => {
      const { jira } = fakeJira(reversedAfterPost(() => json({}, 500)));
      const error = await errorOf(
        jira.createLink(config, 'DEMO-1', { type: 'blocks', key: 'DEMO-2' }),
      );
      expect(error.message).toContain('no se pudo borrar');
    });

    it('no borra un vínculo que ya existía antes', async () => {
      const { jira, writes } = fakeJira({
        'POST /rest/api/3/issueLink': noContent,
        'GET /rest/api/3/issue/DEMO-1': () => json({ fields: { issuelinks: [reversed] } }),
      });
      await errorOf(jira.createLink(config, 'DEMO-1', { type: 'blocks', key: 'DEMO-2' }));
      expect(writes().every((call) => call.method !== 'DELETE')).toBe(true);
    });
  });

  it('borra el vínculo por su id', async () => {
    const { jira, writes } = fakeJira({
      ...links([
        { id: '500', type: { name: 'Relates' }, outwardIssue: { key: 'DEMO-3' } },
        blocksDemo2,
      ]),
      'DELETE /rest/api/3/issueLink/501': noContent,
    });
    await jira.deleteLink(config, 'DEMO-1', { type: 'blocks', key: 'DEMO-2' });
    expect(writes().map((call) => `${call.method} ${call.path}`)).toEqual([
      'DELETE /rest/api/3/issueLink/501',
    ]);
  });

  it('un vínculo que no existe da JIRA_LINK_NOT_FOUND y no borra nada', async () => {
    const { jira, writes } = fakeJira(links([blocksDemo2]));
    const error = await errorOf(
      jira.deleteLink(config, 'DEMO-1', { type: 'relates', key: 'DEMO-2' }),
    );
    expect(error).toMatchObject({ code: 'JIRA_LINK_NOT_FOUND', status: 404 });
    expect(writes()).toHaveLength(0);
  });
});

describe('sprints y backlog', () => {
  it('mueve issues a un sprint con la API Agile', async () => {
    const { jira, writes } = fakeJira({ 'POST /rest/agile/1.0/sprint/5/issue': noContent });
    await jira.moveIssuesToSprint(config, '5', ['DEMO-1', 'DEMO-2']);
    expect(writes()[0]).toMatchObject({ body: { issues: ['DEMO-1', 'DEMO-2'] } });
  });

  it('mueve issues al backlog', async () => {
    const { jira, writes } = fakeJira({ 'POST /rest/agile/1.0/backlog/issue': noContent });
    await jira.moveIssuesToBacklog(config, ['DEMO-3']);
    expect(writes()[0]).toMatchObject({ body: { issues: ['DEMO-3'] } });
  });

  it.each([
    ['sprint mal formado', () => ['5/../1', ['DEMO-1']] as const],
    ['sin issues', () => ['5', []] as const],
    [
      'demasiados issues',
      () =>
        ['5', Array.from({ length: MAX_KEYS_PER_MOVE + 1 }, (_, i) => `DEMO-${i + 1}`)] as const,
    ],
    ['issue de otro proyecto', () => ['5', ['OTRO-1']] as const],
  ])('rechaza %s sin llamar a Jira', async (_name, args) => {
    const { jira, fetchFn } = fakeJira();
    const [sprintId, keys] = args();
    await errorOf(jira.moveIssuesToSprint(config, sprintId, [...keys]));
    expect(fetchFn).not.toHaveBeenCalled();
  });
});

describe('transitionIssue', () => {
  const transitions = {
    transitions: [
      { id: '11', name: 'Empezar', to: { name: 'In Progress' } },
      { id: '31', name: 'Terminar', to: { name: 'Done' } },
    ],
  };

  it('busca la transición por el estado de destino, sin importar mayúsculas', async () => {
    const { jira, writes } = fakeJira({
      'GET /rest/api/3/issue/DEMO-1/transitions': () => json(transitions),
      'POST /rest/api/3/issue/DEMO-1/transitions': noContent,
    });
    await jira.transitionIssue(config, 'DEMO-1', 'in progress');
    expect(writes()[0]!.body).toEqual({ transition: { id: '11' } });
  });

  it('un estado al que no se puede pasar da 409 y no transiciona', async () => {
    const { jira, writes } = fakeJira({
      'GET /rest/api/3/issue/DEMO-1/transitions': () => json(transitions),
    });
    const error = await errorOf(jira.transitionIssue(config, 'DEMO-1', 'Archivado'));
    expect(error).toMatchObject({ code: 'JIRA_TRANSITION_NOT_AVAILABLE', status: 409 });
    expect(writes()).toHaveLength(0);
  });
});

describe('errores de escritura', () => {
  const put = (res: () => Response) => fakeJira({ 'PUT /rest/api/3/issue/DEMO-1': res });
  const edit = { summary: 'x' };

  it.each([
    [401, 'JIRA_AUTH', 502],
    [403, 'JIRA_WRITE_FORBIDDEN', 403],
    [404, 'JIRA_ISSUE_NOT_FOUND', 404],
    [500, 'JIRA_WRITE_UNCONFIRMED', 502],
    [429, 'JIRA_WRITE_UNCONFIRMED', 502],
  ])('traduce el estado %i a %s', async (status, code, httpStatus) => {
    const { jira } = put(() => json({ message: TOKEN }, status));
    const error = await errorOf(jira.updateIssue(config, 'DEMO-1', edit));
    expect(error).toMatchObject({ code, status: httpStatus });
    expect(error.message).not.toContain(TOKEN);
  });

  it('un 400 lleva el mensaje de Jira, acotado', async () => {
    const { jira } = put(() =>
      json({ errorMessages: [], errors: { summary: `Resumen inválido ${'x'.repeat(500)}` } }, 400),
    );
    const error = await errorOf(jira.updateIssue(config, 'DEMO-1', edit));
    expect(error.code).toBe('JIRA_WRITE_INVALID');
    expect(error.message).toContain('Resumen inválido');
    expect(error.message.length).toBeLessThan(400);
  });

  it('sin respuesta pide revisar Jira antes de reintentar, sin credenciales ni URL', async () => {
    const failing = createJiraProvider({
      baseUrl: BASE,
      email: 'persona@ejemplo.test',
      apiToken: TOKEN,
      fetchFn: () => Promise.reject(new Error(`falló ${TOKEN} ${BASE}`)),
    });
    const error = await errorOf(failing.updateIssue(config, 'DEMO-1', edit));
    expect(error.code).toBe('JIRA_WRITE_UNCONFIRMED');
    expect(error.message).toContain('antes de reintentar');
    expect(error.message).not.toContain(TOKEN);
    expect(error.message).not.toContain(BASE);
  });

  it('una escritura no se reintenta con un 429', async () => {
    const { jira, fetchFn } = put(() => json({}, 429));
    await errorOf(jira.updateIssue(config, 'DEMO-1', edit));
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it('usa el método correcto, sin seguir redirecciones, con las credenciales en la cabecera', async () => {
    const { jira, fetchFn } = fakeJira({ 'PUT /rest/api/3/issue/DEMO-1': noContent });
    await jira.updateIssue(config, 'DEMO-1', edit);
    const [url, init] = fetchFn.mock.calls[0]!;
    expect(url).toBe(`${BASE}/rest/api/3/issue/DEMO-1`);
    expect(init.method).toBe('PUT');
    expect(init.redirect).toBe('error');
    expect((init.headers as Record<string, string>).Authorization).toMatch(/^Basic /);
    expect(String(init.body)).not.toContain(TOKEN);
  });
});
