import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { apiError, jsonResponse, renderApp } from '../../test-gateway';
import {
  API,
  fakeFinding,
  fakeReview,
  reviewerGateway,
  statefulReview,
} from './fixtures.test-data';

afterEach(() => {
  vi.unstubAllGlobals();
});

const REPORT = '/repos/1?tool=pr_reviewer&tab=historial&review=1';
const location = () => screen.getByTestId('location').textContent;
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const findButton = (name: string | RegExp) => screen.findByRole('button', { name });
const disabled = (name: string | RegExp) => (button(name) as HTMLButtonElement).disabled;
const open = (name: RegExp) => userEvent.click(button(name));

const plan = {
  body: 'Cuerpo del review inventado.',
  inline: [{ path: 'src/a.ts', line: 4, side: 'RIGHT', body: 'Comentario en línea inventado.' }],
  general: [],
  counts: { accepted: 3, inline: 1, general: 2, outsideChanges: 1, invalidLines: 1 },
  previewHash: 'f'.repeat(64),
};

describe('informe de una revisión', () => {
  it('la dirección de la revisión lleva a su repositorio', async () => {
    reviewerGateway(statefulReview().routes);
    renderApp('/tools/pr_reviewer/reviews/1');
    expect(await screen.findByText('Resumen inventado de la revisión.')).toBeTruthy();
    expect(location()).toBe(REPORT);
  });

  it('con la herramienta deshabilitada, el informe se muestra con un aviso', async () => {
    reviewerGateway(statefulReview().routes, false);
    renderApp('/tools/pr_reviewer/reviews/1');
    expect(await screen.findByText(/está deshabilitado en este repositorio/)).toBeTruthy();
    expect(screen.getByText('Resumen inventado de la revisión.')).toBeTruthy();
    expect(location()).toBe('/tools/pr_reviewer/reviews/1');
  });

  it('una revisión inexistente muestra que no se encontró', async () => {
    reviewerGateway({ [`GET ${API}/reviews/1`]: () => apiError(404, 'REVIEW_NOT_FOUND') });
    renderApp('/tools/pr_reviewer/reviews/1');
    expect(await screen.findByRole('heading', { name: 'Revisión no encontrada' })).toBeTruthy();
  });

  it('el resumen se ve siempre y los niveles empiezan cerrados', async () => {
    reviewerGateway(statefulReview().routes);
    renderApp(REPORT);
    expect(await screen.findByText('Resumen inventado de la revisión.')).toBeTruthy();
    expect(screen.queryByRole('article')).toBeNull();
    await open(/Menores \(2\)/);
    expect(screen.getAllByRole('article')).toHaveLength(2);
    expect(screen.getByText('Posible inconveniente')).toBeTruthy();
    expect(screen.getByText('Sospecha: verificar')).toBeTruthy();
  });

  it('acepta o descarta un nivel entero, o todos, y cuenta los aceptados en el botón', async () => {
    const state = statefulReview();
    reviewerGateway(state.routes);
    renderApp(REPORT);
    await findButton('Aceptar: Menores');
    expect(disabled('Vista previa de publicación')).toBe(true);
    const statuses = () => state.current().findings.map((item) => item.status);

    await userEvent.click(button('Aceptar: Menores'));
    await findButton('Vista previa de publicación - (2 hallazgos)');
    expect(statuses()).toEqual(['pending', 'accepted', 'accepted']);

    await userEvent.click(button('Aceptar todo'));
    await findButton('Vista previa de publicación - (3 hallazgos)');

    await userEvent.click(button('Descartar: Menores'));
    await findButton('Vista previa de publicación - (1 hallazgo)');

    // Descartar de una vez se hace por sección o con «Descartar revisión»: no hay «Descartar todo».
    expect(screen.queryByRole('button', { name: 'Descartar todo' })).toBeNull();
    await userEvent.click(button('Descartar: Críticos'));
    await findButton('Vista previa de publicación');
    expect(statuses()).toEqual(['discarded', 'discarded', 'discarded']);
  });

  it('acepta y edita un hallazgo', async () => {
    const state = statefulReview(fakeReview({ findings: [fakeFinding(1)] }));
    reviewerGateway(state.routes);
    renderApp(REPORT);
    await findButton(/Menores \(1\)/);
    await open(/Menores \(1\)/);
    const card = () => within(screen.getByRole('article'));
    await userEvent.click(card().getByRole('button', { name: 'Aceptar' }));
    expect(await card().findByText('Aceptado')).toBeTruthy();

    await userEvent.click(card().getByRole('button', { name: 'Editar' }));
    const title = card().getByRole('textbox', { name: 'Título' });
    await userEvent.clear(title);
    await userEvent.type(title, 'Título corregido');
    await userEvent.click(card().getByRole('button', { name: 'Guardar' }));
    expect(await card().findByRole('heading', { name: 'Título corregido' })).toBeTruthy();
    expect(state.current().findings[0]).toMatchObject({ status: 'accepted', suggestion: null });
  });

  it('descarta la revisión sin borrarla y permite restaurarla', async () => {
    const state = statefulReview();
    const fetchMock = reviewerGateway(state.routes);
    renderApp(REPORT);
    await userEvent.click(await findButton('Descartar revisión'));
    expect(await screen.findByText('Revisión descartada.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Aceptar|Vista previa/ })).toBeNull();
    await userEvent.click(button('Restaurar revisión'));
    expect(await findButton('Aceptar todo')).toBeTruthy();
    expect(fetchMock.mock.calls.some(([, init]) => init?.method === 'DELETE')).toBe(false);
  });

  it('sin hallazgos deja publicar el resumen solo', async () => {
    const empty = {
      ...plan,
      inline: [],
      counts: { accepted: 0, inline: 0, general: 0, outsideChanges: 0, invalidLines: 0 },
    };
    reviewerGateway({
      [`GET ${API}/reviews/1`]: () => jsonResponse(fakeReview({ findings: [] })),
      [`POST ${API}/reviews/1/publish/preview`]: () => jsonResponse(empty),
    });
    renderApp(REPORT);
    await userEvent.click(await findButton('Vista previa de publicación'));
    const dialog = within(screen.getByRole('dialog'));
    expect(await dialog.findByText('Sin hallazgos: se publica solo el resumen.')).toBeTruthy();
    expect(screen.queryByText('Acepta al menos un hallazgo para publicar.')).toBeNull();
  });

  it('publica solo después de la vista previa y la confirmación', async () => {
    const accepted = fakeReview({ findings: [fakeFinding(1, { status: 'accepted' })] });
    const htmlUrl = 'https://github.com/octo-ejemplo/demo';
    let current = accepted;
    const publish = vi.fn(() => {
      current = { ...accepted, status: 'published', publishedUrl: htmlUrl };
      return jsonResponse({ htmlUrl, downgradedToGeneral: true });
    });
    reviewerGateway({
      [`GET ${API}/reviews/1`]: () => jsonResponse(current),
      [`POST ${API}/reviews/1/publish/preview`]: () => jsonResponse(plan),
      [`POST ${API}/reviews/1/publish`]: publish,
    });
    renderApp(REPORT);
    await userEvent.click(await findButton('Vista previa de publicación - (1 hallazgo)'));
    const dialog = within(screen.getByRole('dialog'));
    expect(await dialog.findByText('Cuerpo del review inventado.')).toBeTruthy();
    expect(dialog.getByText(/líneas que no están en el\s+diff/)).toBeTruthy();
    expect(dialog.queryByText(/posible inconveniente/i)).toBeNull();
    expect(publish).not.toHaveBeenCalled();
    await userEvent.click(dialog.getByRole('button', { name: 'Confirmar y publicar en GitHub' }));
    expect(await screen.findByText('Publicada en GitHub.')).toBeTruthy();
    expect(publish).toHaveBeenCalledTimes(1);
  });

  it('si la vista previa quedó vieja, no publica y ofrece actualizarla', async () => {
    const state = statefulReview(
      fakeReview({ findings: [fakeFinding(1, { status: 'accepted' })] }),
    );
    reviewerGateway({
      ...state.routes,
      [`POST ${API}/reviews/1/publish/preview`]: () => jsonResponse(plan),
      [`POST ${API}/reviews/1/publish`]: () => apiError(409, 'PREVIEW_MISMATCH'),
    });
    renderApp(REPORT);
    await userEvent.click(await findButton(/Vista previa de publicación/));
    await screen.findByText('Cuerpo del review inventado.');
    await userEvent.click(button('Confirmar y publicar en GitHub'));
    expect(await screen.findByText('No se publicó.')).toBeTruthy();
    expect(disabled('Confirmar y publicar en GitHub')).toBe(true);
    await userEvent.click(button('Actualizar vista previa'));
    await findButton('Confirmar y publicar en GitHub');
    expect(screen.queryByText('No se publicó.')).toBeNull();
  });
});

describe('arreglos sugeridos', () => {
  const suggested = (rest = {}) =>
    fakeFinding(1, {
      severity: 'critical',
      suggestedChange: { original: 'const viejo = 1;', replacement: 'const nuevo = 2;' },
      publishSuggestion: true,
      ...rest,
    });

  it('la tarjeta muestra el antes y el después, y el interruptor se guarda', async () => {
    const state = statefulReview(fakeReview({ findings: [suggested()] }));
    reviewerGateway(state.routes);
    renderApp(REPORT);
    expect(await screen.findByText('Arreglos sugeridos')).toBeTruthy();
    await open(/Críticos \(1\)/);
    const card = within(screen.getByRole('article'));
    expect(card.getByText('Trae un arreglo')).toBeTruthy();
    expect(card.getByText('- const viejo = 1;')).toBeTruthy();
    expect(card.getByText('+ const nuevo = 2;')).toBeTruthy();
    const toggle = card.getByRole('switch', { name: 'Publicar como sugerencia aplicable' });
    expect(toggle.getAttribute('aria-checked')).toBe('true');
    await userEvent.click(toggle);
    expect(await card.findByText(/sube el comentario sin el arreglo/)).toBeTruthy();
    expect(state.current().findings[0]?.publishSuggestion).toBe(false);
    expect(state.current().findings[0]?.status).toBe('pending');
  });

  it('la vista previa muestra las líneas que el arreglo elimina', async () => {
    // La pestaña tiene un arreglo viejo: manda el que llega con la vista previa.
    const finding = suggested({ status: 'accepted' });
    const state = statefulReview(fakeReview({ findings: [finding] }));
    reviewerGateway({
      ...state.routes,
      [`POST ${API}/reviews/1/publish/preview`]: () =>
        jsonResponse({
          ...plan,
          inlineChanges: [{ original: 'console.log(1);', replacement: '' }],
          inline: [
            {
              path: 'src/a.ts',
              line: 4,
              side: 'RIGHT',
              body: 'Explicación en línea.\n\n```suggestion\n```',
            },
          ],
        }),
    });
    renderApp(REPORT);
    await userEvent.click(await findButton(/Vista previa de publicación/));
    expect(await screen.findByText('Arreglo propuesto: elimina estas líneas')).toBeTruthy();
    expect(within(screen.getByRole('dialog')).getByText('- console.log(1);')).toBeTruthy();
    expect(screen.getByText('Explicación en línea.')).toBeTruthy();
    expect(within(screen.getByRole('dialog')).queryByText('- const viejo = 1;')).toBeNull();
  });
});
