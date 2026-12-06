import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  JiraConfig,
  defaultRepoConfig,
  type BacklogChange,
  type ChangePreview,
} from '@atalaya/contracts';
import { apiError, fakeGateway, fakeRepo, jsonResponse, renderApp } from '../test-gateway';

afterEach(() => vi.unstubAllGlobals());

const HASH = 'a'.repeat(64);

const repoWith = (writeEnabled: boolean, linked = true) => ({
  ...fakeRepo(),
  config: {
    ...defaultRepoConfig(),
    jira: linked ? JiraConfig.parse({ projectKey: 'DEMO', writeEnabled }) : null,
  },
});

const change = (id: number, patch: Partial<BacklogChange> = {}): BacklogChange => ({
  id,
  repoId: 1,
  originTool: 'story_lint',
  title: `Cambio ${id}`,
  summary: null,
  status: 'pending',
  ops: [
    {
      type: 'update_fields',
      key: 'DEMO-1',
      before: { summary: 'Título viejo' },
      after: { summary: 'Título nuevo' },
    },
  ],
  results: [{ status: 'pending' }],
  createdAt: '2026-12-06T12:00:00.000Z',
  appliedAt: null,
  undoneAt: null,
  ...patch,
});

const preview = (patch: Partial<ChangePreview> = {}): ChangePreview => ({
  id: 3,
  repoId: 1,
  originTool: 'story_lint',
  title: 'Cambio 3',
  summary: 'Corrige el título de DEMO-1 para que diga lo que entrega.',
  status: 'pending',
  ops: [
    {
      index: 0,
      type: 'update_fields',
      title: 'Editar DEMO-1',
      keys: ['DEMO-1'],
      rows: [{ label: 'Título', before: 'Título viejo', after: 'Título nuevo' }],
      conflictFields: [],
    },
  ],
  hasConflicts: false,
  writeEnabled: true,
  previewHash: HASH,
  ...patch,
});

const repoRoutes = (writeEnabled = true, linked = true) => ({
  'GET /api/repos/1': () => jsonResponse(repoWith(writeEnabled, linked)),
});

const history = (...changes: BacklogChange[]) => ({
  'GET /api/backlog-changes?repo=1': () => jsonResponse({ changes }),
});

const previewRoute = (body: ChangePreview) => ({
  'GET /api/backlog-changes/3/preview': () => jsonResponse(body),
});

describe('historial de cambios al backlog', () => {
  it('lista los cambios sin la columna de origen y con el estado completo', async () => {
    fakeGateway({
      ...repoRoutes(),
      ...history(
        change(3),
        change(2, { status: 'partially_applied', results: [{ status: 'applied' }] }),
      ),
    });
    renderApp('/repos/1/backlog-changes');
    expect(await screen.findByRole('heading', { name: 'Cambios al backlog' })).toBeTruthy();
    expect(await screen.findByText('Cambio 3')).toBeTruthy();
    expect(screen.getByText('Aplicado Parcialmente')).toBeTruthy();
    expect(screen.queryByRole('columnheader', { name: 'Origen' })).toBeNull();
    expect(screen.queryByText('story_lint')).toBeNull();
    // El repositorio ya está elegido arriba: no se repite ni se ofrece cambiarlo.
    expect(screen.queryByText('octo-ejemplo/demo')).toBeNull();
    expect(screen.queryByRole('combobox')).toBeNull();
    expect(screen.getByRole('link', { name: /Volver al repositorio/ })).toBeTruthy();
  });

  it('sin Jira vinculado avisa con un enlace a la configuración y no pide el historial', async () => {
    const fetchMock = fakeGateway(repoRoutes(true, false));
    renderApp('/repos/1/backlog-changes');
    const link = await screen.findByRole('link', { name: 'Vincúlalo en la configuración' });
    expect(link.getAttribute('href')).toBe('/repos/1/settings');
    expect(fetchMock.mock.calls.some(([url]) => String(url).includes('backlog-changes?'))).toBe(
      false,
    );
  });

  it('con la escritura deshabilitada explica por qué no se puede deshacer, con enlace', async () => {
    fakeGateway({
      ...repoRoutes(false),
      ...history(change(2, { status: 'applied', results: [{ status: 'applied' }] })),
    });
    renderApp('/repos/1/backlog-changes');
    const link = await screen.findByRole('link', { name: 'Habilítala en la configuración' });
    expect(link.getAttribute('href')).toBe('/repos/1/settings');
    const undo = await screen.findByRole('button', { name: 'Deshacer' });
    expect((undo as HTMLButtonElement).disabled).toBe(true);
  });

  it('«Ver detalle» muestra el resumen y el resultado de cada operación', async () => {
    fakeGateway({
      ...repoRoutes(),
      ...history(
        change(2, {
          status: 'applied',
          summary: 'Corrige el título de DEMO-1.',
          results: [{ status: 'applied' }],
        }),
      ),
    });
    renderApp('/repos/1/backlog-changes');
    await userEvent.click(await screen.findByRole('button', { name: 'Ver detalle' }));
    expect(screen.getByText('Corrige el título de DEMO-1.')).toBeTruthy();
    expect(screen.getByText('Editar DEMO-1 (título)')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Ocultar detalle' })).toBeTruthy();
  });

  it('el detalle nombra el campo del responsable en español, no assigneeId', async () => {
    fakeGateway({
      ...repoRoutes(),
      ...history(
        change(2, {
          status: 'applied',
          ops: [
            {
              type: 'update_fields',
              key: 'DEMO-1',
              before: { assigneeId: null },
              after: { assigneeId: 'abc123' },
            },
          ],
          results: [{ status: 'applied' }],
        }),
      ),
    });
    renderApp('/repos/1/backlog-changes');
    await userEvent.click(await screen.findByRole('button', { name: 'Ver detalle' }));
    expect(screen.getByText('Editar DEMO-1 (responsable)')).toBeTruthy();
    expect(screen.queryByText(/assigneeId/)).toBeNull();
  });

  it('el diálogo de deshacer incluye lo que falló al deshacer y no los issues creados', async () => {
    const ops: BacklogChange['ops'] = [
      { type: 'create_issue', draft: { type: 'story', summary: 'Historia nueva' } },
      {
        type: 'update_fields',
        key: 'DEMO-1',
        before: { summary: 'a' },
        after: { summary: 'b' },
      },
      {
        type: 'update_fields',
        key: 'DEMO-2',
        before: { summary: 'c' },
        after: { summary: 'd' },
      },
    ];
    fakeGateway({
      ...repoRoutes(),
      ...history(
        change(2, {
          status: 'applied',
          ops,
          results: [
            { status: 'applied', createdKey: 'DEMO-9' },
            { status: 'undone' },
            { status: 'undo_failed', code: 'CONFLICT', message: 'cambió' },
          ],
        }),
      ),
    });
    renderApp('/repos/1/backlog-changes');
    await userEvent.click(await screen.findByRole('button', { name: 'Deshacer' }));
    const dialog = await screen.findByRole('dialog');
    const items = within(dialog)
      .getAllByRole('listitem')
      .map((item) => item.textContent);
    expect(items).toEqual(['Editar DEMO-2 (título)']);
  });

  it('una operación sin confirmar se ve en el detalle y entra en el diálogo de deshacer', async () => {
    const ops: BacklogChange['ops'] = [
      { type: 'update_fields', key: 'DEMO-1', before: { summary: 'a' }, after: { summary: 'b' } },
    ];
    fakeGateway({
      ...repoRoutes(),
      ...history(
        change(2, {
          status: 'partially_applied',
          ops,
          results: [
            { status: 'unconfirmed', code: 'JIRA_WRITE_UNCONFIRMED', message: 'Revise Jira.' },
          ],
        }),
      ),
    });
    renderApp('/repos/1/backlog-changes');
    await userEvent.click(await screen.findByRole('button', { name: 'Ver detalle' }));
    expect(screen.getByText('Sin confirmar')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Deshacer' }));
    const dialog = await screen.findByRole('dialog');
    expect(
      within(dialog)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual(['Editar DEMO-1 (título)']);
  });

  it('un cambio que se está aplicando se ve como Aplicando', async () => {
    fakeGateway({ ...repoRoutes(), ...history(change(3, { status: 'applying' })) });
    renderApp('/repos/1/backlog-changes');
    expect(await screen.findByText('Aplicando')).toBeTruthy();
  });

  it('deshacer pide confirmación y llama al gateway', async () => {
    const undo = vi.fn(() =>
      jsonResponse(change(2, { status: 'undone', results: [{ status: 'undone' }] })),
    );
    fakeGateway({
      ...repoRoutes(),
      ...history(change(2, { status: 'applied', results: [{ status: 'applied' }] })),
      'POST /api/backlog-changes/2/undo': undo,
    });
    renderApp('/repos/1/backlog-changes');
    await userEvent.click(await screen.findByRole('button', { name: 'Deshacer' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/Editar DEMO-1/)).toBeTruthy();
    expect(undo).not.toHaveBeenCalled();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Deshacer en Jira' }));
    expect(await within(dialog).findByText('Los cambios se deshicieron en Jira.')).toBeTruthy();
    expect(undo).toHaveBeenCalledTimes(1);
  });
});

describe('vista previa de un cambio', () => {
  const open = async () => {
    renderApp('/repos/1/backlog-changes');
    await userEvent.click(await screen.findByRole('button', { name: 'Revisar' }));
    return screen.findByRole('dialog');
  };

  it('muestra el resumen de quien propone y el antes y el después', async () => {
    fakeGateway({ ...repoRoutes(), ...history(change(3)), ...previewRoute(preview()) });
    const dialog = await open();
    expect(
      await within(dialog).findByText('Corrige el título de DEMO-1 para que diga lo que entrega.'),
    ).toBeTruthy();
    expect(within(dialog).getByText('Título viejo')).toBeTruthy();
    expect(within(dialog).getByText('Título nuevo')).toBeTruthy();
    // Salir es con la ✕: no hay botón Cancelar ni «Volver a comprobar».
    expect(within(dialog).getByRole('button', { name: 'Cerrar' })).toBeTruthy();
    expect(within(dialog).queryByRole('button', { name: 'Cancelar' })).toBeNull();
    expect(within(dialog).queryByRole('button', { name: 'Volver a comprobar' })).toBeNull();
    expect(dialog.className).toContain('scrollbar-none');
  });

  it('sin resumen no inventa uno', async () => {
    fakeGateway({
      ...repoRoutes(),
      ...history(change(3)),
      ...previewRoute(preview({ summary: null })),
    });
    const dialog = await open();
    await within(dialog).findByText('Título nuevo');
    expect(within(dialog).queryByText(/Este cambio va a/)).toBeNull();
  });

  it('confirmar manda el hash de lo mostrado y enseña el resultado', async () => {
    const apply = vi.fn((body: unknown) => {
      expect(body).toEqual({ previewHash: HASH });
      return jsonResponse(change(3, { status: 'applied', results: [{ status: 'applied' }] }));
    });
    fakeGateway({
      ...repoRoutes(),
      ...history(change(3)),
      ...previewRoute(preview()),
      'POST /api/backlog-changes/3/apply': apply,
    });
    const dialog = await open();
    await userEvent.click(
      await within(dialog).findByRole('button', { name: 'Confirmar y aplicar en Jira' }),
    );
    expect(await within(dialog).findByText('Los cambios se aplicaron en Jira.')).toBeTruthy();
    expect(apply).toHaveBeenCalledTimes(1);
    // La ✕ de arriba y el «Cerrar» del pie.
    expect(within(dialog).getAllByRole('button', { name: 'Cerrar' })).toHaveLength(2);
  });

  it('con un conflicto no se puede aplicar, pero sí descartar', async () => {
    const discard = vi.fn(() => jsonResponse(change(3, { status: 'discarded' })));
    fakeGateway({
      ...repoRoutes(),
      ...history(change(3)),
      ...previewRoute(
        preview({
          hasConflicts: true,
          ops: [{ ...preview().ops[0]!, conflictFields: ['Título'] }],
        }),
      ),
      'POST /api/backlog-changes/3/discard': discard,
    });
    const dialog = await open();
    await within(dialog).findByText(/Algo cambió en Jira después de proponer el cambio/);
    expect(within(dialog).getByText(/Esto cambió en Jira desde que se propuso/)).toBeTruthy();
    const apply = within(dialog).getByRole('button', { name: 'Confirmar y aplicar en Jira' });
    expect((apply as HTMLButtonElement).disabled).toBe(true);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Descartar cambio' }));
    await waitFor(() => expect(discard).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('con la escritura deshabilitada no deja aplicar y enlaza a la configuración', async () => {
    fakeGateway({
      ...repoRoutes(false),
      ...history(change(3)),
      ...previewRoute(preview({ writeEnabled: false })),
    });
    const dialog = await open();
    const link = await within(dialog).findByRole('link', {
      name: 'Habilítala en la configuración',
    });
    expect(link.getAttribute('href')).toBe('/repos/1/settings');
    const apply = within(dialog).getByRole('button', { name: 'Confirmar y aplicar en Jira' });
    expect((apply as HTMLButtonElement).disabled).toBe(true);
  });

  it('si Jira cambió mientras tanto (409 CONFLICT) lista qué cambió', async () => {
    fakeGateway({
      ...repoRoutes(),
      ...history(change(3)),
      ...previewRoute(preview()),
      'POST /api/backlog-changes/3/apply': () =>
        jsonResponse(
          {
            code: 'CONFLICT',
            message: 'conflicto',
            conflicts: [{ opIndex: 0, key: 'DEMO-1', fields: ['Título'] }],
          },
          409,
        ),
    });
    const dialog = await open();
    await userEvent.click(
      await within(dialog).findByRole('button', { name: 'Confirmar y aplicar en Jira' }),
    );
    expect(await within(dialog).findByText('DEMO-1: Título')).toBeTruthy();
    expect(within(dialog).getByText(/No se pudo aplicar/)).toBeTruthy();
  });

  it('tras un 409 PREVIEW_MISMATCH relee la vista previa y confirma con el hash nuevo', async () => {
    const NEW_HASH = 'b'.repeat(64);
    let reads = 0;
    const bodies: unknown[] = [];
    fakeGateway({
      ...repoRoutes(),
      ...history(change(3)),
      'GET /api/backlog-changes/3/preview': () => {
        reads += 1;
        return jsonResponse(preview({ previewHash: reads === 1 ? HASH : NEW_HASH }));
      },
      'POST /api/backlog-changes/3/apply': (body) => {
        bodies.push(body);
        return bodies.length === 1
          ? apiError(409, 'PREVIEW_MISMATCH')
          : jsonResponse(change(3, { status: 'applied', results: [{ status: 'applied' }] }));
      },
    });
    const dialog = await open();
    const confirm = () =>
      within(dialog).findByRole('button', { name: 'Confirmar y aplicar en Jira' });
    await userEvent.click(await confirm());
    await waitFor(() => expect(reads).toBe(2));
    // Con la vista previa nueva, confirmar manda el hash nuevo y no repite el 409.
    await waitFor(async () =>
      expect((await confirm()) as HTMLButtonElement).toHaveProperty('disabled', false),
    );
    await userEvent.click(await confirm());
    expect(await within(dialog).findByText('Los cambios se aplicaron en Jira.')).toBeTruthy();
    expect(bodies).toEqual([{ previewHash: HASH }, { previewHash: NEW_HASH }]);
  });

  it('un cambio ya aplicado se puede ver pero no volver a aplicar', async () => {
    fakeGateway({
      ...repoRoutes(),
      ...history(change(3)),
      ...previewRoute(preview({ status: 'applied' })),
    });
    const dialog = await open();
    await within(dialog).findByText(/ya no se puede aplicar/);
    const apply = within(dialog).getByRole('button', { name: 'Confirmar y aplicar en Jira' });
    expect((apply as HTMLButtonElement).disabled).toBe(true);
    expect(within(dialog).queryByRole('button', { name: 'Descartar cambio' })).toBeNull();
  });

  it('un error al preparar la vista previa se explica', async () => {
    fakeGateway({
      ...repoRoutes(),
      ...history(change(3)),
      'GET /api/backlog-changes/3/preview': () => apiError(503, 'JIRA_NOT_CONFIGURED'),
    });
    const dialog = await open();
    expect(await within(dialog).findByText(/credenciales de Jira/)).toBeTruthy();
  });
});

describe('enlace de una herramienta', () => {
  it('/backlog-changes?change=ID lleva a la página del repositorio del cambio', async () => {
    fakeGateway({
      ...repoRoutes(),
      ...history(change(3)),
      ...previewRoute(preview()),
    });
    renderApp('/backlog-changes?change=3');
    expect(await screen.findByRole('dialog')).toBeTruthy();
    expect(screen.getByTestId('location').textContent).toBe('/repos/1/backlog-changes?change=3');
  });

  it('sin un cambio válido es una página no encontrada', async () => {
    fakeGateway();
    renderApp('/backlog-changes?change=abc');
    expect(await screen.findByText(/no encontrad/i)).toBeTruthy();
  });
});

describe('aviso en la página del repositorio', () => {
  const repoPage = (writeEnabled = true, linked = true) => ({
    'GET /api/repos/1': () => jsonResponse(repoWith(writeEnabled, linked)),
  });

  it('avisa con la cantidad de pendientes y enlaza a la revisión', async () => {
    fakeGateway({
      ...repoPage(),
      ...history(change(3), change(4), change(2, { status: 'applied' })),
    });
    renderApp('/repos/1');
    expect(
      await screen.findByText('Hay 2 cambios al backlog de Jira esperando tu revisión.'),
    ).toBeTruthy();
    const link = screen.getByRole('link', { name: 'Revisar' });
    expect(link.getAttribute('href')).toBe('/repos/1/backlog-changes');
  });

  it('con uno solo habla en singular', async () => {
    fakeGateway({ ...repoPage(), ...history(change(3)) });
    renderApp('/repos/1');
    expect(
      await screen.findByText('Hay 1 cambio al backlog de Jira esperando tu revisión.'),
    ).toBeTruthy();
  });

  it('sin pendientes no muestra nada', async () => {
    fakeGateway({ ...repoPage(), ...history(change(2, { status: 'applied' })) });
    renderApp('/repos/1');
    await screen.findByRole('heading', { name: 'octo-ejemplo/demo' });
    await waitFor(() => expect(screen.queryByText(/esperando tu revisión/)).toBeNull());
  });

  it('sin Jira vinculado no pide el historial ni muestra nada', async () => {
    const fetchMock = fakeGateway(repoPage(true, false));
    renderApp('/repos/1');
    await screen.findByRole('heading', { name: 'octo-ejemplo/demo' });
    expect(screen.queryByText(/esperando tu revisión/)).toBeNull();
    expect(fetchMock.mock.calls.some(([url]) => String(url).includes('backlog-changes'))).toBe(
      false,
    );
  });

  it('si el historial falla no estorba', async () => {
    fakeGateway({
      ...repoPage(),
      'GET /api/backlog-changes?repo=1': () => apiError(500, 'INTERNAL_ERROR'),
    });
    renderApp('/repos/1');
    await screen.findByRole('heading', { name: 'octo-ejemplo/demo' });
    expect(screen.queryByText(/esperando tu revisión/)).toBeNull();
  });
});
