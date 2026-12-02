import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AccessAlert } from '@atalaya/contracts';
import { apiError, fakeGateway, jsonResponse, renderApp } from '../test-gateway';

afterEach(() => vi.unstubAllGlobals());

const alert: AccessAlert = {
  id: 7,
  kind: 'missing_oauth',
  detail: '',
  route: '/mcp',
  occurrences: 3,
  firstSeenAt: '2026-03-15T12:00:00.000Z',
  lastSeenAt: '2026-03-15T13:00:00.000Z',
};

const withAlerts = (alerts: AccessAlert[], routes: Parameters<typeof fakeGateway>[0] = {}) =>
  fakeGateway({ 'GET /api/access/alerts': () => jsonResponse({ alerts }), ...routes });

describe('alertas de acceso', () => {
  it('muestra qué pasó y qué hacer, y la quita al descartarla', async () => {
    withAlerts([alert], {
      'POST /api/access/alerts/7/dismiss': () => jsonResponse({ alerts: [] }),
    });
    renderApp('/');
    expect(await screen.findByText(/sin la marca «oauth»/)).toBeTruthy();
    expect(screen.getByText(/Desactiva Managed OAuth/)).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Descartar' }));
    expect(screen.queryByText(/sin la marca «oauth»/)).toBeNull();
  });

  it('nombra la cuenta no autorizada parcialmente oculta', async () => {
    withAlerts([{ ...alert, kind: 'foreign_email', detail: 'i***@otro.test' }]);
    renderApp('/');
    expect(await screen.findByText(/no autorizada \(i\*\*\*@otro\.test\)/)).toBeTruthy();
  });

  it('si no se puede descartar, lo dice y la conserva', async () => {
    withAlerts([alert], {
      'POST /api/access/alerts/7/dismiss': () => apiError(500, 'INTERNAL_ERROR'),
    });
    renderApp('/');
    await userEvent.click(await screen.findByRole('button', { name: 'Descartar' }));
    expect(await screen.findByText(/No se pudo descartar la alerta/)).toBeTruthy();
    expect(screen.getByText(/sin la marca «oauth»/)).toBeTruthy();
  });
});
