import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  defaultJiraConfig,
  type JiraOptionsResponse,
  type Repo,
  type ResolvedToolConfig,
} from '@atalaya/contracts';
import {
  apiError,
  fakeGateway,
  fakeRepo,
  healthyBody,
  jsonResponse,
  renderApp,
} from '../test-gateway';
import { webTools } from '../tools/registry';
import type { SettingsProps } from '../tools/types';

afterEach(() => {
  vi.unstubAllGlobals();
  webTools.splice(0);
});

type Gateway = NonNullable<Parameters<typeof fakeGateway>[0]>;

/** Gateway con un repo que recuerda lo que se le guarda. */
function setup({
  repo = fakeRepo(),
  tool = { enabled: true, settings: {} } as ResolvedToolConfig,
  routes = {} as Gateway,
} = {}) {
  const state: { repo: Repo; tool: ResolvedToolConfig } = { repo, tool };
  const fetchMock = fakeGateway({
    'GET /api/repos': () => jsonResponse({ repos: [state.repo] }),
    'GET /api/repos/1': () =>
      jsonResponse({ ...state.repo, toolsResolved: { pr_reviewer: state.tool } }),
    'PUT /api/repos/1/config': (body) => {
      state.repo = { ...state.repo, config: body as Repo['config'] };
      return jsonResponse(state.repo);
    },
    'PUT /api/repos/1/tools/pr_reviewer': (body) => {
      state.tool = body as ResolvedToolConfig;
      state.repo.config.tools = { pr_reviewer: state.tool };
      return jsonResponse(state.repo);
    },
    ...routes,
  });
  const view = renderApp('/repos/1/settings');
  return { state, fetchMock, view };
}

const section = async (name: string) => within(await screen.findByRole('region', { name }));
const button = (scope: Pick<typeof screen, 'getByRole'>, name: string) =>
  scope.getByRole<HTMLButtonElement>('button', { name });
const location = () => screen.getByTestId('location').textContent;

describe('configuración del repositorio', () => {
  it('se llega desde la página del repo', async () => {
    fakeGateway({ 'GET /api/repos/1': () => jsonResponse(fakeRepo()) });
    renderApp('/repos/1');
    await userEvent.click(
      await screen.findByRole('link', { name: 'Configuración del repositorio' }),
    );
    expect(location()).toBe('/repos/1/settings');
    expect(
      await screen.findByRole('heading', { name: 'Configuración del repositorio' }),
    ).toBeTruthy();
  });

  it('la barra reconoce el repositorio en esta ruta', async () => {
    setup();
    expect(await screen.findByRole('navigation', { name: 'Herramientas' })).toBeTruthy();
  });

  it.each(['/repos/abc/settings', '/repos/9/settings'])('%s: repo no encontrado', async (path) => {
    fakeGateway({ 'GET /api/repos/9': () => apiError(404, 'REPO_NOT_FOUND') });
    renderApp(path);
    expect(await screen.findByRole('heading', { name: 'Repositorio no encontrado' })).toBeTruthy();
  });

  it('otro error se informa y permite reintentar', async () => {
    fakeGateway({ 'GET /api/repos/1': () => apiError(500, 'INVALID_STORED_CONFIG') });
    renderApp('/repos/1/settings');
    expect(await screen.findByText('No se pudo cargar el repositorio')).toBeTruthy();
  });
});

describe('sección GitHub', () => {
  it('muestra la conexión y los errores de la verificación en español', async () => {
    setup({
      routes: { 'POST /api/repos/1/github/check': () => apiError(502, 'GITHUB_AUTH') },
    });
    const github = await section('GitHub');
    expect(await github.findByText('persona-ejemplo')).toBeTruthy();
    await userEvent.click(button(github, 'Verificar acceso a GitHub'));
    expect(await github.findByText(/GitHub rechazó el token/)).toBeTruthy();
  });
});

describe('sección Jira', () => {
  const check: Gateway = {
    'POST /api/repos/1/jira/check': (body) =>
      jsonResponse({
        ok: true,
        projectKey: (body as { projectKey: string }).projectKey,
        projectName: 'Proyecto demo',
        message: 'La cuenta accede al proyecto.',
      }),
  };

  it('solo permite guardar la clave verificada', async () => {
    const { state } = setup({ routes: check });
    const jira = await section('Jira');
    const input = await jira.findByLabelText('Clave del proyecto');
    await userEvent.type(input, 'DEMO');
    expect(button(jira, 'Guardar').disabled).toBe(true);
    await userEvent.click(button(jira, 'Verificar'));
    await jira.findByText('La cuenta accede al proyecto.');
    expect(state.repo.config.jira).toBeNull();

    await userEvent.type(input, 'X');
    expect(button(jira, 'Guardar').disabled).toBe(true);
    await userEvent.type(input, '{Backspace}');
    await userEvent.click(button(jira, 'Verificar'));
    await jira.findByText('La cuenta accede al proyecto.');
    await userEvent.click(button(jira, 'Guardar'));
    expect(await jira.findByText('Proyecto vinculado.')).toBeTruthy();
    expect(state.repo.config.jira).toEqual(defaultJiraConfig('DEMO'));
  });

  it('rechaza una clave mal formada sin llamar al gateway', async () => {
    const { fetchMock } = setup();
    const jira = await section('Jira');
    await userEvent.type(await jira.findByLabelText('Clave del proyecto'), 'demo');
    await userEvent.click(button(jira, 'Verificar'));
    expect(jira.getByRole('alert').textContent).toContain('mayúscula');
    expect(fetchMock.mock.calls.some(([url]) => url.endsWith('/jira/check'))).toBe(false);
  });

  it('muestra el error de Jira y no deja guardar', async () => {
    setup({
      routes: { 'POST /api/repos/1/jira/check': () => apiError(404, 'JIRA_PROJECT_NOT_FOUND') },
    });
    const jira = await section('Jira');
    await userEvent.type(await jira.findByLabelText('Clave del proyecto'), 'NADA');
    await userEvent.click(button(jira, 'Verificar'));
    expect(await jira.findByText(/JIRA_PROJECT_NOT_FOUND/)).toBeTruthy();
    expect(button(jira, 'Guardar').disabled).toBe(true);
  });

  it('desvincula', async () => {
    const repo = fakeRepo();
    repo.config.jira = defaultJiraConfig('DEMO');
    const { state } = setup({ repo });
    const jira = await section('Jira');
    await userEvent.click(await jira.findByRole('button', { name: 'Desvincular' }));
    expect(await jira.findByText('Proyecto desvinculado.')).toBeTruthy();
    expect(state.repo.config.jira).toBeNull();
  });

  it('sin Jira configurado muestra el motivo en vez del formulario y deja desvincular', async () => {
    const repo = fakeRepo();
    repo.config.jira = defaultJiraConfig('DEMO');
    setup({
      repo,
      routes: { 'GET /api/health': () => jsonResponse({ ...healthyBody, jiraConfigured: false }) },
    });
    const jira = await section('Jira');
    expect(await jira.findByText('Falta configurar Jira.')).toBeTruthy();
    expect(jira.queryByLabelText('Clave del proyecto')).toBeNull();
    expect(button(jira, 'Desvincular')).toBeTruthy();
  });
});

describe('configuración del proyecto de Jira', () => {
  const options: JiraOptionsResponse = {
    boards: [
      { id: '1', name: 'Tablero demo', type: 'scrum' },
      { id: '7', name: 'Soporte', type: 'kanban' },
    ],
    pointsField: { id: 'customfield_10016', name: 'Story point estimate' },
    linkTypes: [
      { name: 'Relates', inward: 'relates to', outward: 'relates to' },
      { name: 'Impide', inward: 'is blocked by', outward: 'blocks' },
    ],
    statuses: [
      { name: 'To Do', category: 'todo' },
      { name: 'Done', category: 'done' },
    ],
  };
  const route = 'GET /api/repos/1/jira/options';
  const linked = (jira = defaultJiraConfig('DEMO')) => {
    const repo = fakeRepo();
    repo.config.jira = jira;
    return repo;
  };
  const withOptions = (repo = linked()) =>
    setup({ repo, routes: { [route]: () => jsonResponse(options) } });
  const boardList = async () =>
    (await section('Jira')).findByLabelText<HTMLSelectElement>('Tablero de los sprints');

  it('muestra la escritura apagada y nada que guardar', async () => {
    withOptions();
    await boardList();
    const jira = await section('Jira');
    expect(
      jira.getByRole('switch', { name: 'Escritura en Jira' }).getAttribute('aria-checked'),
    ).toBe('false');
    expect(jira.getByText(/Cada cambio se confirma antes de aplicarse/)).toBeTruthy();
    expect(button(jira, 'Guardar configuración').disabled).toBe(true);
    // Los puntos, el vínculo y el formato de las claves no se eligen.
    expect(jira.queryAllByRole('combobox')).toHaveLength(1);
    expect(jira.queryAllByRole('textbox')).toHaveLength(1);
  });

  it('guarda lo elegido y completa solo los puntos y el vínculo de bloqueo', async () => {
    const { state, view } = withOptions();
    await userEvent.selectOptions(await boardList(), 'Soporte (Kanban)');
    const jira = await section('Jira');
    await userEvent.click(jira.getByRole('checkbox', { name: /Done/ }));
    await userEvent.click(jira.getByRole('switch', { name: 'Escritura en Jira' }));
    await userEvent.click(button(jira, 'Guardar configuración'));
    expect(await jira.findByText('Configuración de Jira guardada.')).toBeTruthy();
    expect(state.repo.config.jira).toEqual({
      ...defaultJiraConfig('DEMO'),
      boardId: '7',
      storyPointsField: 'customfield_10016',
      blockLinkType: 'Impide',
      doneStatuses: ['Done'],
      writeEnabled: true,
    });

    view.unmount();
    renderApp('/repos/1/settings');
    expect((await boardList()).value).toBe('7');
  });

  it('desmarcar lo recién marcado no deja nada que guardar', async () => {
    withOptions();
    await boardList();
    const jira = await section('Jira');
    const done = jira.getByRole('checkbox', { name: /Done/ });
    await userEvent.click(done);
    expect(button(jira, 'Guardar configuración').disabled).toBe(false);
    await userEvent.click(done);
    expect(button(jira, 'Guardar configuración').disabled).toBe(true);
  });

  it('conserva y avisa lo guardado que Jira ya no informa', async () => {
    withOptions(linked({ ...defaultJiraConfig('DEMO'), boardId: '99', doneStatuses: ['Viejo'] }));
    const list = await boardList();
    expect(list.value).toBe('99');
    expect(list.selectedOptions[0]?.textContent).toContain('no figura en Jira');
    const jira = await section('Jira');
    expect(jira.getByRole<HTMLInputElement>('checkbox', { name: /Viejo/ }).checked).toBe(true);
  });

  it('sin vínculo que se lea «blocked by» ni campo de puntos, quedan Blocks y sin campo', async () => {
    const { state } = setup({
      repo: linked(),
      routes: { [route]: () => jsonResponse({ ...options, pointsField: null, linkTypes: [] }) },
    });
    await userEvent.selectOptions(await boardList(), 'Tablero demo (Scrum)');
    const jira = await section('Jira');
    await userEvent.click(button(jira, 'Guardar configuración'));
    await jira.findByText('Configuración de Jira guardada.');
    expect(state.repo.config.jira).toMatchObject({
      storyPointsField: null,
      blockLinkType: 'Blocks',
    });
  });

  it('si Jira falla al leer las opciones lo informa y deja reintentar', async () => {
    let calls = 0;
    setup({
      repo: linked(),
      routes: {
        [route]: () => (calls++ === 0 ? apiError(502, 'JIRA_AUTH') : jsonResponse(options)),
      },
    });
    const jira = await section('Jira');
    expect(await jira.findByText(/JIRA_AUTH/)).toBeTruthy();
    await userEvent.click(button(jira, 'Reintentar'));
    expect(await boardList()).toBeTruthy();
  });

  it('no guarda si el proyecto vinculado cambió entretanto', async () => {
    const { state } = withOptions();
    await userEvent.selectOptions(await boardList(), 'Soporte (Kanban)');
    state.repo = { ...state.repo, config: { ...state.repo.config, jira: null } };
    const jira = await section('Jira');
    await userEvent.click(button(jira, 'Guardar configuración'));
    expect(await jira.findByText(/cambió entretanto/)).toBeTruthy();
    expect(state.repo.config.jira).toBeNull();
  });

  it('guarda solo lo cambiado acá y conserva lo que otro cambió entretanto', async () => {
    const { state } = withOptions(linked({ ...defaultJiraConfig('DEMO'), writeEnabled: true }));
    await userEvent.selectOptions(await boardList(), 'Soporte (Kanban)');
    // Otra pestaña apaga la escritura y la API cambia el formato de las claves.
    const other = {
      ...defaultJiraConfig('DEMO'),
      writeEnabled: false,
      idPattern: '^(DEMO|OPS)-\\d+$',
    };
    state.repo = { ...state.repo, config: { ...state.repo.config, jira: other } };

    const jira = await section('Jira');
    await userEvent.click(button(jira, 'Guardar configuración'));
    expect(await jira.findByText('Configuración de Jira guardada.')).toBeTruthy();
    expect(state.repo.config.jira).toEqual({
      ...other,
      boardId: '7',
      storyPointsField: 'customfield_10016',
      blockLinkType: 'Impide',
    });
    // Lo guardado es lo que ve la pantalla: sin cambios pendientes.
    expect(button(jira, 'Guardar configuración').disabled).toBe(true);
  });

  it('un cambio hecho acá sobre la escritura gana sobre lo guardado entretanto', async () => {
    const { state } = withOptions();
    await boardList();
    state.repo = {
      ...state.repo,
      config: {
        ...state.repo.config,
        jira: { ...defaultJiraConfig('DEMO'), doneStatuses: ['To Do'] },
      },
    };
    const jira = await section('Jira');
    await userEvent.click(jira.getByRole('switch', { name: 'Escritura en Jira' }));
    await userEvent.click(jira.getByRole('checkbox', { name: /Done/ }));
    await userEvent.click(button(jira, 'Guardar configuración'));
    await jira.findByText('Configuración de Jira guardada.');
    expect(state.repo.config.jira).toMatchObject({ writeEnabled: true, doneStatuses: ['Done'] });
  });

  it('al vincular otro proyecto la configuración vuelve a los valores por defecto', async () => {
    const { state } = setup({
      repo: linked({ ...defaultJiraConfig('DEMO'), boardId: '7', writeEnabled: true }),
      routes: {
        [route]: () => jsonResponse(options),
        'POST /api/repos/1/jira/check': () =>
          jsonResponse({
            ok: true,
            projectKey: 'OTRO',
            projectName: 'Otro',
            message: 'La cuenta accede al proyecto.',
          }),
      },
    });
    await boardList();
    const jira = await section('Jira');
    const input = jira.getByLabelText('Clave del proyecto');
    await userEvent.clear(input);
    await userEvent.type(input, 'OTRO');
    await userEvent.click(button(jira, 'Verificar'));
    await jira.findByText('La cuenta accede al proyecto.');
    await userEvent.click(button(jira, 'Guardar'));
    expect(await jira.findByRole('heading', { name: 'Configuración de OTRO' })).toBeTruthy();
    expect(state.repo.config.jira).toEqual(defaultJiraConfig('OTRO'));
  });
});

describe('descripción y contexto', () => {
  it.each([
    ['Contexto del repositorio', 'context', 'Contexto guardado.'],
    ['Descripción del repositorio', 'description', 'Descripción guardada.'],
  ] as const)('%s: guarda y se recarga', async (name, field, done) => {
    const { state, view } = setup();
    const area = await section(name);
    expect(button(area, 'Guardar').disabled).toBe(true);
    const text = area.getByRole<HTMLTextAreaElement>('textbox');
    await userEvent.clear(text);
    await userEvent.type(text, 'texto nuevo');
    await userEvent.click(button(area, 'Guardar'));
    expect(await area.findByText(done)).toBeTruthy();
    expect(state.repo.config[field]).toBe('texto nuevo');

    view.unmount();
    renderApp('/repos/1/settings');
    const again = await section(name);
    expect(again.getByRole<HTMLTextAreaElement>('textbox').value).toBe('texto nuevo');
  });

  it('un error al guardar se informa y conserva lo escrito', async () => {
    setup({ routes: { 'PUT /api/repos/1/config': () => apiError(500, 'FALLO') } });
    const area = await section('Contexto del repositorio');
    await userEvent.type(area.getByRole('textbox'), 'x');
    await userEvent.click(button(area, 'Guardar'));
    expect(await area.findByText('No se pudo guardar')).toBeTruthy();
    expect(button(area, 'Guardar').disabled).toBe(false);
  });
});

describe('sección Herramientas', () => {
  const toolSwitch = async () =>
    (await section('Herramientas')).findByRole<HTMLButtonElement>('switch');

  it('el interruptor dice su estado, se guarda y se recarga', async () => {
    const { state, view } = setup();
    const control = await toolSwitch();
    expect(control.textContent).toBe('Habilitado para demo');
    await userEvent.click(control);
    expect(control.textContent).toBe('No habilitado para demo');
    const tools = await section('Herramientas');
    await userEvent.click(button(tools, 'Guardar'));
    expect(await tools.findByText('Configuración guardada.')).toBeTruthy();
    expect(state.tool.enabled).toBe(false);

    view.unmount();
    renderApp('/repos/1/settings');
    expect((await toolSwitch()).getAttribute('aria-checked')).toBe('false');
  });

  it('sin formulario muestra los settings como JSON, y nada si están vacíos', async () => {
    const { view } = setup();
    await toolSwitch();
    expect(screen.queryByText('Mostrar JSON')).toBeNull();
    view.unmount();
    setup({ tool: { enabled: true, settings: { umbral: 3 } } });
    await toolSwitch();
    expect(screen.getByText('Mostrar JSON')).toBeTruthy();
    expect(screen.getByText(/"umbral": 3/)).toBeTruthy();
  });

  const form = ({ settings, onChange, errors }: SettingsProps) => (
    <label>
      Umbral
      <input
        value={String((settings as { umbral?: string }).umbral ?? '')}
        onChange={(event) => onChange({ umbral: event.target.value })}
      />
      {errors?.map((error) => (
        <span key={error.path}>campo: {error.message}</span>
      ))}
    </label>
  );

  it('usa el SettingsComponent registrado y guarda lo que entrega', async () => {
    webTools.push({ toolId: 'pr_reviewer', SettingsComponent: form });
    const { state } = setup();
    const tools = await section('Herramientas');
    await userEvent.type(await tools.findByLabelText('Umbral'), '7');
    await userEvent.click(button(tools, 'Guardar'));
    await tools.findByText('Configuración guardada.');
    expect(state.tool.settings).toEqual({ umbral: '7' });
  });

  const invalid = (path: string) => () =>
    jsonResponse(
      {
        code: 'INVALID_SETTINGS',
        message: 'La configuración no es válida.',
        errors: [{ path, message: 'Debe ser un número.' }],
      },
      400,
    );

  it('un 400 del servicio llega al campo del formulario', async () => {
    webTools.push({ toolId: 'pr_reviewer', SettingsComponent: form });
    setup({ routes: { 'PUT /api/repos/1/tools/pr_reviewer': invalid('umbral') } });
    const tools = await section('Herramientas');
    await userEvent.type(await tools.findByLabelText(/Umbral/), 'a');
    await userEvent.click(button(tools, 'Guardar'));
    expect(await tools.findByText('campo: Debe ser un número.')).toBeTruthy();
    expect(tools.getByText('La configuración no es válida.')).toBeTruthy();
    expect(tools.queryByRole('listitem', { name: /umbral/ })).toBeNull();
  });

  it('sin formulario, los errores se listan con su campo', async () => {
    setup({ routes: { 'PUT /api/repos/1/tools/pr_reviewer': invalid('umbral') } });
    await userEvent.click(await toolSwitch());
    const tools = await section('Herramientas');
    await userEvent.click(button(tools, 'Guardar'));
    expect(await tools.findByText('umbral:')).toBeTruthy();
  });

  it('con el servicio caído queda deshabilitada con el motivo y el resto funciona', async () => {
    webTools.push({ toolId: 'pr_reviewer', SettingsComponent: form });
    const { state } = setup({
      tool: { enabled: true, settings: {}, unavailable: true },
      routes: { 'GET /api/tools': () => jsonResponse({ tools: [] }) },
    });
    const tools = await section('Herramientas');
    expect(await tools.findByText(/no responde/)).toBeTruthy();
    expect(tools.getByRole('heading', { name: 'pr_reviewer' })).toBeTruthy();
    expect(tools.getByRole('switch').matches(':disabled')).toBe(true);
    expect(tools.getByLabelText('Umbral').matches(':disabled')).toBe(true);
    const context = await section('Contexto del repositorio');
    expect(context.getByRole('textbox').matches(':disabled')).toBe(false);

    state.tool = { enabled: true, settings: {} };
    await userEvent.click(button(tools, 'Reintentar'));
    await waitFor(() => expect(tools.getByRole('switch').matches(':disabled')).toBe(false));
  });
});

describe('eliminar el repositorio', () => {
  it('pide confirmación, se puede cancelar y al confirmar vuelve al inicio', async () => {
    const { fetchMock } = setup({
      routes: { 'DELETE /api/repos/1': () => new Response(null, { status: 204 }) },
    });
    const deleted = () => fetchMock.mock.calls.some(([, init]) => init?.method === 'DELETE');
    const open = async () =>
      userEvent.click(await screen.findByRole('button', { name: 'Eliminar repositorio' }));

    await open();
    await userEvent.click(button(within(screen.getByRole('dialog')), 'Cancelar'));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(deleted()).toBe(false);

    await open();
    await userEvent.click(button(within(screen.getByRole('dialog')), 'Sí, eliminar'));
    await waitFor(() => expect(location()).toBe('/'));
    expect(deleted()).toBe(true);
  });

  it('si falla, lo informa en el modal y se queda', async () => {
    setup({ routes: { 'DELETE /api/repos/1': () => apiError(500, 'FALLO') } });
    await userEvent.click(await screen.findByRole('button', { name: 'Eliminar repositorio' }));
    const dialog = within(screen.getByRole('dialog'));
    await userEvent.click(button(dialog, 'Sí, eliminar'));
    expect(await dialog.findByText('No se pudo eliminar')).toBeTruthy();
    expect(location()).toBe('/repos/1/settings');
  });
});
