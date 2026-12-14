import { afterEach, describe, expect, it } from 'vitest';
import {
  ChangeSetInput,
  defaultRepoConfig,
  JiraConfig,
  serviceMcpSchema,
  SprintMapEditOptions,
  type Repo,
  type SprintMapAction,
  type TaskIssue,
  type TaskSprint,
} from '@atalaya/contracts';
import {
  AppError,
  INTERNAL_TOKEN_HEADER,
  openDatabase,
  type CachedTaskReader,
  type Db,
} from '@atalaya/core';
import { buildApp } from '../app.js';
import { migrate } from '../db.js';
import { createGatewayClient } from '../gateway-client.js';
import { buildChange } from './build.js';

const TOKEN = 't'.repeat(32);

const config = (patch: Record<string, unknown> = {}) => ({
  ...defaultRepoConfig(),
  jira: JiraConfig.parse({
    projectKey: 'DEMO',
    boardId: '1',
    storyPointsField: 'customfield_1',
    writeEnabled: true,
    ...patch,
  }),
});

const issue = (key: string, patch: Partial<TaskIssue> = {}): TaskIssue => ({
  key,
  id: key.replace('DEMO-', '10'),
  url: `https://ejemplo.test/browse/${key}`,
  summary: `Título de ${key}`,
  description: 'Texto',
  type: 'story',
  status: { name: 'Por hacer', category: 'todo' },
  points: 3,
  assignee: { id: 'cuenta-1', name: 'Ana Prueba' },
  epicKey: null,
  parentKey: null,
  labels: [],
  sprintIds: ['5'],
  links: [{ type: 'blocks', key: 'DEMO-3' }],
  createdAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-01T10:00:00.000Z',
  resolvedAt: null,
  ...patch,
});

const sprint = (id: string, state: TaskSprint['state'], startDate: string | null = null) => ({
  id,
  boardId: '1',
  name: `Sprint ${id}`,
  state,
  goal: null,
  startDate,
  endDate: null,
  completeDate: null,
});

interface World {
  issues?: TaskIssue[];
  sprints?: TaskSprint[];
  stale?: boolean;
  peopleError?: AppError;
}

function reader(world: World = {}): CachedTaskReader {
  const issues = world.issues ?? [
    issue('DEMO-1'),
    issue('DEMO-2', { sprintIds: [] }),
    issue('DEMO-50', { type: 'epic' }),
    issue('DEMO-51', { type: 'epic', status: { name: 'Lista', category: 'done' } }),
  ];
  const sprints = world.sprints ?? [
    sprint('3', 'closed'),
    sprint('5', 'active'),
    sprint('9', 'future', '2027-02-01T00:00:00.000Z'),
    sprint('8', 'future', '2027-01-01T00:00:00.000Z'),
  ];
  const cached = <T>(data: T) => ({
    data,
    cachedAt: '2026-12-13T12:00:00.000Z',
    stale: world.stale ?? false,
  });
  return {
    getIssue: async (_config: unknown, key: string) => {
      const found = issues.find((candidate) => candidate.key === key);
      if (!found) throw new AppError('JIRA_ISSUE_NOT_FOUND', `No existe ${key}.`, 404);
      return cached(found);
    },
    searchIssues: async () => cached({ issues }),
    listSprints: async () => cached(sprints),
    listAssignableUsers: async () => {
      if (world.peopleError) throw world.peopleError;
      return cached([{ id: 'cuenta-1', name: 'Ana Prueba' }]);
    },
    listTransitions: async () => cached([{ name: 'En curso', category: 'in_progress' as const }]),
  } as unknown as CachedTaskReader;
}

/** La acción armada, validada como la validará el gateway. */
async function built(action: SprintMapAction, world: World = {}) {
  const change = await buildChange(reader(world), config(), action);
  return ChangeSetInput.parse({ repoId: 1, originTool: 'sprint_map', ...change });
}

const codeOf = (promise: Promise<unknown>) =>
  promise.then(
    () => 'sin error',
    (error: unknown) => (error as AppError).code,
  );

describe('armado del cambio por acción', () => {
  const create: SprintMapAction = {
    type: 'create',
    title: 'Historia nueva',
    destination: 'backlog',
  };

  it('crear en el backlog, sin campos vacíos', async () => {
    const change = await built({ ...create, description: '   ' });
    expect(change.title).toBe('Crear la historia «Historia nueva»');
    expect(change.ops).toEqual([
      { type: 'create_issue', draft: { type: 'story', summary: 'Historia nueva' } },
    ]);
  });

  it('crear en el sprint actual o en el siguiente, con todos los campos', async () => {
    const change = await built({
      ...create,
      description: 'Detalle',
      points: 5,
      assigneeId: 'cuenta-1',
      epicKey: 'DEMO-50',
      destination: 'current',
    });
    expect(change.ops).toEqual([
      {
        type: 'create_issue',
        draft: {
          type: 'story',
          summary: 'Historia nueva',
          description: 'Detalle',
          points: 5,
          assigneeId: 'cuenta-1',
          parentKey: 'DEMO-50',
        },
        sprintId: '5',
      },
    ]);
    expect((await built({ ...create, destination: 'next' })).ops[0]).toMatchObject({
      sprintId: '8',
    });
  });

  it('editar solo lo que cambia, con su valor anterior', async () => {
    const change = await built({
      type: 'update',
      key: 'DEMO-1',
      changes: { title: 'Otro título', description: 'Texto', points: 8, assigneeId: null },
    });
    expect(change.ops).toEqual([
      {
        type: 'update_fields',
        key: 'DEMO-1',
        before: { summary: 'Título de DEMO-1', points: 3, assigneeId: 'cuenta-1' },
        after: { summary: 'Otro título', points: 8, assigneeId: null },
      },
    ]);
  });

  it('cambiar el estado solo a una transición que informa Jira', async () => {
    const move = { type: 'update' as const, key: 'DEMO-1', changes: {} };
    expect((await built({ ...move, status: 'en curso' })).ops).toEqual([
      { type: 'transition', key: 'DEMO-1', before: 'Por hacer', after: 'En curso' },
    ]);
    expect(await codeOf(built({ ...move, status: 'Terminada' }))).toBe(
      'JIRA_TRANSITION_NOT_AVAILABLE',
    );
  });

  it('no propone un cambio sin diferencias', async () => {
    expect(await codeOf(built({ type: 'update', key: 'DEMO-1', changes: { points: 3 } }))).toBe(
      'NO_CHANGES',
    );
  });

  it('no reescribe una descripción con contenido no soportado', async () => {
    const world = { issues: [issue('DEMO-1', { description: '[contenido no soportado]' })] };
    expect(
      await codeOf(
        built({ type: 'update', key: 'DEMO-1', changes: { description: 'Nueva' } }, world),
      ),
    ).toBe('DESCRIPTION_NOT_EDITABLE');
  });

  it('agregar un bloqueo desde el issue del proyecto', async () => {
    expect((await built({ type: 'add_link', from: 'DEMO-1', to: 'DEMO-2' })).ops).toEqual([
      { type: 'add_link', key: 'DEMO-1', link: { type: 'blocks', key: 'DEMO-2' } },
    ]);
    // El que bloquea es de otro proyecto: se escribe desde el bloqueado.
    expect((await built({ type: 'add_link', from: 'OTRO-4', to: 'DEMO-2' })).ops).toEqual([
      { type: 'add_link', key: 'DEMO-2', link: { type: 'is_blocked_by', key: 'OTRO-4' } },
    ]);
  });

  it('rechaza un bloqueo repetido, a sí misma o entre dos ajenas', async () => {
    const add = (from: string, to: string) => codeOf(built({ type: 'add_link', from, to }));
    expect(await add('DEMO-1', 'DEMO-3')).toBe('LINK_EXISTS');
    expect(await add('DEMO-1', 'DEMO-1')).toBe('INVALID_LINK');
    expect(await add('OTRO-1', 'OTRO-2')).toBe('INVALID_LINK');
  });

  it('avisa antes de cerrar un ciclo, directo, indirecto o con lo pendiente', async () => {
    const world = {
      issues: [
        issue('DEMO-1', { links: [{ type: 'blocks', key: 'DEMO-2' }] }),
        issue('DEMO-2', { links: [{ type: 'blocks', key: 'DEMO-3' }] }),
        issue('DEMO-3', { links: [{ type: 'is_blocked_by', key: 'DEMO-2' }] }),
        issue('DEMO-4', { links: [] }),
      ],
    };
    const add: SprintMapAction = { type: 'add_link', from: 'DEMO-3', to: 'DEMO-1' };
    await expect(buildChange(reader(world), config(), add)).rejects.toMatchObject({
      code: 'BLOCK_CYCLE',
      message: 'Se formaría un ciclo de bloqueo: DEMO-3 → DEMO-1 → DEMO-2 → DEMO-3.',
    });
    // Con la confirmación del usuario sigue hacia la vista previa.
    await expect(
      buildChange(reader(world), config(), add, { acceptCycle: true }),
    ).resolves.toMatchObject({ title: 'DEMO-3 bloquea a DEMO-1' });
    const pending: SprintMapAction = { type: 'add_link', from: 'DEMO-4', to: 'DEMO-1' };
    await expect(
      buildChange(reader(world), config(), pending, {
        pendingBlocks: [{ from: 'DEMO-1', to: 'DEMO-4' }],
      }),
    ).rejects.toMatchObject({ code: 'BLOCK_CYCLE' });
  });

  it('quitar un bloqueo que existe', async () => {
    expect((await built({ type: 'remove_link', from: 'DEMO-1', to: 'DEMO-3' })).ops).toEqual([
      { type: 'remove_link', key: 'DEMO-1', link: { type: 'blocks', key: 'DEMO-3' } },
    ]);
    expect(await codeOf(built({ type: 'remove_link', from: 'DEMO-1', to: 'DEMO-2' }))).toBe(
      'LINK_NOT_FOUND',
    );
  });

  it('mover al sprint siguiente o al backlog, recordando dónde estaba', async () => {
    expect((await built({ type: 'move', key: 'DEMO-1', destination: 'next' })).ops).toEqual([
      {
        type: 'move_to_sprint',
        sprintId: '8',
        keys: ['DEMO-1'],
        before: [{ key: 'DEMO-1', sprintId: '5' }],
      },
    ]);
    expect((await built({ type: 'move', key: 'DEMO-1', destination: 'backlog' })).ops).toEqual([
      { type: 'move_to_backlog', keys: ['DEMO-1'], before: [{ key: 'DEMO-1', sprintId: '5' }] },
    ]);
    expect(await codeOf(built({ type: 'move', key: 'DEMO-2', destination: 'backlog' }))).toBe(
      'NO_CHANGES',
    );
  });

  it('avisa si no hay sprint siguiente, si no hay campo de puntos o si Jira no responde', async () => {
    expect(
      await codeOf(built({ ...create, destination: 'next' }, { sprints: [sprint('5', 'active')] })),
    ).toBe('SPRINT_NOT_FOUND');
    expect(
      await codeOf(
        buildChange(reader(), config({ storyPointsField: null }), { ...create, points: 1 }),
      ),
    ).toBe('POINTS_NOT_CONFIGURED');
    expect(
      await codeOf(built({ type: 'move', key: 'DEMO-1', destination: 'next' }, { stale: true })),
    ).toBe('JIRA_UNAVAILABLE');
  });
});

describe('rutas de edición', () => {
  const opened: Db[] = [];
  afterEach(() => {
    for (const db of opened.splice(0)) db.close();
  });

  function setup(world: World & { writeEnabled?: boolean; reject?: [number, unknown] } = {}) {
    const db = openDatabase({ path: ':memory:' });
    opened.push(db);
    migrate(db);
    const repo: Repo = {
      id: 1,
      owner: 'ejemplo',
      name: 'repo',
      config: config({ writeEnabled: world.writeEnabled ?? true }),
      createdAt: 'x',
      updatedAt: 'x',
    };
    const registered: unknown[] = [];
    const gateway = createGatewayClient({
      baseUrl: 'http://127.0.0.1:3001',
      internalToken: TOKEN,
      fetchFn: async (url, init) => {
        if (!String(url).endsWith('/internal/backlog-changes')) {
          return new Response(JSON.stringify(repo));
        }
        registered.push(JSON.parse(String(init?.body)));
        const [status, body] = world.reject ?? [
          201,
          { id: 4, reviewUrl: '/backlog-changes?change=4' },
        ];
        return new Response(JSON.stringify(body), { status });
      },
    });
    const app = buildApp({
      internalToken: TOKEN,
      gateway,
      jira: (work) => work(reader(world)),
      db,
    });
    const headers = { [INTERNAL_TOKEN_HEADER]: TOKEN };
    const get = (url: string) => app.inject({ url, headers });
    const propose = (action: unknown) =>
      app.inject({
        method: 'POST',
        url: '/changes?repo=ejemplo/repo',
        headers,
        payload: { action },
      });
    return { app, get, propose, registered };
  }

  const action = { type: 'move', key: 'DEMO-1', destination: 'backlog' };

  it('registra el cambio como pendiente y devuelve dónde revisarlo', async () => {
    const { propose, registered } = setup();
    const response = await propose(action);
    expect(response.statusCode).toBe(201);
    expect(response.json()).toEqual({ id: 4, reviewUrl: '/backlog-changes?change=4' });
    expect(registered).toMatchObject([{ repoId: 1, originTool: 'sprint_map' }]);
  });

  it('sin escritura habilitada no propone ni ofrece opciones', async () => {
    const { propose, get, registered } = setup({ writeEnabled: false });
    expect((await propose(action)).json().code).toBe('WRITE_DISABLED');
    expect((await get('/edit-options?repo=ejemplo/repo')).statusCode).toBe(403);
    expect(registered).toEqual([]);
  });

  it('rechaza una acción inválida y muestra lo que rechaza el gateway', async () => {
    const invalid = await setup().propose({ type: 'apply', id: 1 });
    expect(invalid.statusCode).toBe(400);
    const rejected = await setup({
      reject: [400, { code: 'INVALID_CHANGE_SET', message: 'Cambio inválido.' }],
    }).propose(action);
    expect(rejected.json()).toMatchObject({ code: 'INVALID_CHANGE_SET' });
    const down = await setup({ reject: [500, {}] }).propose(action);
    expect(down.json().code).toBe('GATEWAY_UNAVAILABLE');
  });

  it('entrega las opciones de edición: personas, épicas sin terminar y sprints', async () => {
    const response = await setup().get('/edit-options?repo=ejemplo/repo');
    expect(SprintMapEditOptions.parse(response.json())).toEqual({
      assignees: [{ id: 'cuenta-1', name: 'Ana Prueba', initials: 'AP' }],
      epics: [{ key: 'DEMO-50', title: 'Título de DEMO-50' }],
      activeSprint: { id: '5', name: 'Sprint 5' },
      nextSprint: { id: '8', name: 'Sprint 8' },
      warnings: [],
    });
  });

  it('sin permiso para listar personas avisa y sigue', async () => {
    const peopleError = new AppError('JIRA_SCOPE_MISSING', 'Falta un permiso.', 403);
    const response = await setup({ peopleError }).get('/edit-options?repo=ejemplo/repo');
    expect(response.json()).toMatchObject({ assignees: [], warnings: ['ASSIGNEES_UNAVAILABLE'] });
  });

  it('informa las transiciones válidas', async () => {
    const response = await setup().get('/issues/DEMO-1/transitions?repo=ejemplo/repo');
    expect(response.json()).toEqual({ statuses: [{ name: 'En curso', category: 'in_progress' }] });
  });

  it('ninguna herramienta MCP puede editar el sprint', async () => {
    const declared = serviceMcpSchema.parse((await setup().get('/internal/mcp')).json());
    expect(declared.tools.map((tool) => tool.name).sort()).toEqual([
      'get_sprint_state',
      'submit_sprint_summary',
    ]);
  });
});
