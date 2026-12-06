import { act, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { apiError, jsonResponse, renderApp } from '../../test-gateway';
import { API, REPO_PATH, fakeReview, reviewerGateway } from './fixtures.test-data';
import { focusChars, requestTexts } from './requestText';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const summary = {
  number: 7,
  title: 'Cambio de ejemplo',
  author: 'persona-de-ejemplo',
  updatedAt: '2026-03-15T12:00:00Z',
  htmlUrl: 'https://github.com/octo-ejemplo/demo/pull/7',
};

const entry = (filename: string, rest: object = {}) => ({
  filename,
  status: 'modified',
  additions: 2,
  deletions: 1,
  patchChars: 20,
  ignored: false,
  ...rest,
});

const detail = {
  ...summary,
  body: null,
  headSha: 'a'.repeat(40),
  baseSha: 'b'.repeat(40),
  headRef: 'cambio',
  baseRef: 'main',
  files: [
    entry('src/a.ts'),
    entry('src/grande.ts'),
    entry('package-lock.json', { ignored: true }),
    entry('NOTAS.md', { ignored: true }),
  ],
};

const SIZES: Record<string, number> = {
  'src/a.ts': 100,
  'src/grande.ts': 900,
  'package-lock.json': 50,
  'NOTAS.md': 40,
  'docs/guia.md': 60,
};

const pullRoutes = {
  [`GET ${REPO_PATH}/pulls`]: () => jsonResponse({ pulls: [summary] }),
  [`GET ${REPO_PATH}/pulls/7`]: () => jsonResponse(detail),
  [`POST ${REPO_PATH}/pulls/7/input-size`]: (body: unknown) => {
    const { files = ['src/a.ts', 'src/grande.ts'] } = body as { files?: string[] };
    return jsonResponse({
      headSha: detail.headSha,
      warnChars: 600,
      baseChars: 200,
      files: files.map((filename) => ({ filename, chars: SIZES[filename] })),
    });
  },
};

const copyButtons = () =>
  screen.getAllByRole('button', { name: /^Copiar:/ }) as HTMLButtonElement[];
const checkbox = (name: RegExp) => screen.getByRole('checkbox', { name }) as HTMLInputElement;

describe('pull requests', () => {
  it('la herramienta entra por el registro, con sus dos pestañas y la nota del contexto', async () => {
    reviewerGateway(pullRoutes);
    renderApp('/repos/1?tool=pr_reviewer');
    expect(await screen.findByRole('tab', { name: 'Pull requests' })).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Historial' })).toBeTruthy();
    expect(screen.queryByRole('tab', { name: 'Contexto' })).toBeNull();
    const hint = screen.getByRole('link', { name: 'configuración del repositorio' });
    expect(hint.getAttribute('href')).toBe('/repos/1/settings');
    expect(await screen.findByText('Cambio de ejemplo')).toBeTruthy();
  });

  it('sobre el umbral avisa pero deja copiar, y el aviso se va al destildar; la web no pide ninguna revisión', async () => {
    const user = userEvent.setup();
    const fetchMock = reviewerGateway(pullRoutes);
    renderApp('/repos/1?tool=pr_reviewer&tab=pulls');
    await user.click(await screen.findByRole('button', { name: 'Pedir revisión' }));
    const alert = await screen.findByText(/supera el umbral de 600/);
    expect(alert.textContent).toMatch(/~\d+ caracteres/);
    expect(alert.closest('[role="alert"]')).toBeTruthy();
    // El diálogo y la lista de archivos se desplazan sin mostrar su barra.
    expect(screen.getByRole('dialog').className).toContain('scrollbar-none');
    expect(checkbox(/grande/).closest('ul')?.className).toContain('scrollbar-none');
    expect(copyButtons().every((item) => !item.disabled)).toBe(true);
    expect(checkbox(/NOTAS\.md/).checked).toBe(false);
    expect(checkbox(/package-lock/).checked).toBe(false);

    await user.click(checkbox(/grande/));
    expect(await screen.findByText(/1 archivo · ~300 caracteres/)).toBeTruthy();
    expect(screen.queryByText(/supera el umbral/)).toBeNull();
    expect(copyButtons().every((item) => !item.disabled)).toBe(true);
    await user.click(copyButtons()[0]!);
    expect(await navigator.clipboard.readText()).toBe(
      '/mcp__atalaya__pr_reviewer_review_pull_request octo-ejemplo/demo 7 src/a.ts',
    );

    // Marcar un ignorado mide solo lo que faltaba.
    await user.click(checkbox(/package-lock/));
    expect(await screen.findByText(/2 archivos · ~350 caracteres/)).toBeTruthy();
    const posts = fetchMock.mock.calls.filter(([, init]) => init?.method === 'POST');
    expect(posts.every(([url]) => url.endsWith('/input-size'))).toBe(true);
    expect(posts.at(-1)![1]!.body).toBe(JSON.stringify({ files: ['package-lock.json'] }));

    await user.click(checkbox(/package-lock/));
    await user.click(checkbox(/src\/a/));
    expect(screen.getByText('Marca al menos un archivo.')).toBeTruthy();
    expect(copyButtons().every((item) => item.disabled)).toBe(true);
  });

  it('el Markdown arranca desmarcado y, al marcarlo, entra en el tamaño y en el texto', async () => {
    const user = userEvent.setup();
    reviewerGateway(pullRoutes);
    renderApp('/repos/1?tool=pr_reviewer&tab=pulls');
    await user.click(await screen.findByRole('button', { name: 'Pedir revisión' }));
    await screen.findByText(/supera el umbral/);
    const notes = checkbox(/NOTAS\.md.*ignorado/);
    expect(notes).toMatchObject({ checked: false, disabled: false });

    await user.click(checkbox(/grande/));
    await user.click(notes);
    expect(await screen.findByText(/2 archivos · ~340 caracteres/)).toBeTruthy();
    await user.click(copyButtons()[0]!);
    expect(await navigator.clipboard.readText()).toBe(
      '/mcp__atalaya__pr_reviewer_review_pull_request octo-ejemplo/demo 7 src/a.ts,NOTAS.md',
    );
    await user.click(copyButtons()[1]!);
    expect(await navigator.clipboard.readText()).toContain('["src/a.ts","NOTAS.md"]');
  });

  it('en un PR de solo documentación se puede marcar un archivo y copiar el pedido', async () => {
    const user = userEvent.setup();
    const files = [entry('NOTAS.md', { ignored: true }), entry('docs/guia.md', { ignored: true })];
    reviewerGateway({
      ...pullRoutes,
      [`GET ${REPO_PATH}/pulls/7`]: () => jsonResponse({ ...detail, files }),
      [`POST ${REPO_PATH}/pulls/7/input-size`]: (body: unknown) => {
        const { files: wanted = [] } = body as { files?: string[] };
        return jsonResponse({
          headSha: detail.headSha,
          warnChars: 600,
          baseChars: 200,
          files: wanted.map((filename) => ({ filename, chars: SIZES[filename] })),
        });
      },
    });
    renderApp('/repos/1?tool=pr_reviewer&tab=pulls');
    await user.click(await screen.findByRole('button', { name: 'Pedir revisión' }));
    expect(await screen.findByText('Marca al menos un archivo.')).toBeTruthy();
    expect(copyButtons().every((item) => item.disabled)).toBe(true);

    await user.click(checkbox(/guia/));
    expect(await screen.findByText(/1 archivo · ~260 caracteres/)).toBeTruthy();
    expect(copyButtons().every((item) => !item.disabled)).toBe(true);
    await user.click(copyButtons()[0]!);
    expect(await navigator.clipboard.readText()).toBe(
      '/mcp__atalaya__pr_reviewer_review_pull_request octo-ejemplo/demo 7 docs/guia.md',
    );
  });

  it('las casillas se marcan con el teclado', async () => {
    const user = userEvent.setup();
    reviewerGateway(pullRoutes);
    renderApp('/repos/1?tool=pr_reviewer&tab=pulls');
    await user.click(await screen.findByRole('button', { name: 'Pedir revisión' }));
    await screen.findByText(/supera el umbral/);
    const notes = checkbox(/NOTAS\.md/);
    notes.focus();
    await user.keyboard(' ');
    expect(notes.checked).toBe(true);
  });

  it('si no se puede medir, lo explica y no deja copiar', async () => {
    reviewerGateway({
      ...pullRoutes,
      [`POST ${REPO_PATH}/pulls/7/input-size`]: () => apiError(502, 'GITHUB_UNAVAILABLE'),
    });
    renderApp('/repos/1?tool=pr_reviewer&tab=pulls');
    await userEvent.click(await screen.findByRole('button', { name: 'Pedir revisión' }));
    const dialog = within(screen.getByRole('dialog'));
    expect(await dialog.findByText('No se pudo medir el pedido.')).toBeTruthy();
    expect(copyButtons().every((item) => item.disabled)).toBe(true);
  });
});

describe('texto del pedido', () => {
  const base = { repo: 'octo-ejemplo/demo', prNumber: 7, files: null, focusNote: '' };

  it('con lo elegido por defecto, el comando no lista archivos', () => {
    expect(requestTexts(base).command).toBe(
      '/mcp__atalaya__pr_reviewer_review_pull_request octo-ejemplo/demo 7',
    );
    expect(focusChars('  ')).toBe(0);
  });

  it.each([
    { focusNote: 'mira los errores' },
    { files: ['con espacio.ts'] },
    { files: ['a,b.ts'] },
  ])('sin comando cuando no lo admite %j, y la instrucción lo lleva como dato', (change) => {
    const texts = requestTexts({ ...base, ...change });
    expect(texts.command).toBeNull();
    expect(texts.noCommandReason).toBeTruthy();
    const value = 'focusNote' in change ? change.focusNote : change.files[0]!;
    expect(texts.sentence).toContain(JSON.stringify(value).slice(1, -1));
  });
});

describe('historial', () => {
  it('muestra un borrador nuevo sin recargar la página', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let reviews = [] as ReturnType<typeof fakeReview>[];
    reviewerGateway({
      [`GET ${API}/reviews?repo=octo-ejemplo%2Fdemo`]: () => jsonResponse({ reviews }),
    });
    renderApp('/repos/1?tool=pr_reviewer&tab=historial');
    expect(await screen.findByText(/Todavía no hay revisiones/)).toBeTruthy();
    reviews = [fakeReview(), fakeReview({ id: 2, prNumber: 8, status: 'discarded' })];
    await act(() => vi.advanceTimersByTimeAsync(5_000));
    const link = await screen.findByRole('link', { name: '#7 Cambio de ejemplo' });
    expect(link.getAttribute('href')).toBe('/repos/1?tool=pr_reviewer&tab=historial&review=1');
    expect(screen.getByText('No publicada')).toBeTruthy();
    expect(screen.getByText('Descartada')).toBeTruthy();
  });

  it('una revisión de otro repositorio se abre por su propia dirección', async () => {
    reviewerGateway({
      [`GET ${API}/reviews/1`]: () => jsonResponse(fakeReview({ repoName: 'otro' })),
    });
    renderApp('/repos/1?tool=pr_reviewer&tab=historial&review=1');
    expect(await screen.findByText('El repositorio ya no está en Atalaya.')).toBeTruthy();
  });
});
