import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { VersionStatus } from '@atalaya/contracts';
import { apiError, fakeGateway, jsonResponse, renderApp } from '../test-gateway';

afterEach(() => vi.unstubAllGlobals());

const installed = 'a'.repeat(40);
const head = 'b'.repeat(40);

const upToDate: VersionStatus = {
  checkedAt: '2026-03-15T12:00:00.000Z',
  state: 'up-to-date',
  installed,
  updater: null,
  remote: { ok: true, head: installed, pending: [], totalPending: 0 },
};

const overdue: VersionStatus = {
  ...upToDate,
  state: 'overdue',
  updater: {
    lastCheck: '2026-03-15T10:00:00.000Z',
    stale: true,
    lastScheduledRun: '2026-03-15T07:00:00.000Z',
    lastResult: { at: '2026-03-15T07:01:00.000Z', result: 'revertida' },
    failedCommit: head,
  },
  remote: {
    ok: true,
    head,
    pending: [{ sha: head, title: 'Cambio de ejemplo', date: '2026-03-14T12:00:00Z' }],
    totalPending: 3,
  },
};

const withStatus = (status: VersionStatus) =>
  fakeGateway({ 'GET /api/system/version': () => jsonResponse(status) });

describe('Versión instalada', () => {
  it('al día y sin actualizador', async () => {
    withStatus(upToDate);
    renderApp('/configuracion/version');
    expect(await screen.findByText('Está al día.')).toBeTruthy();
    expect(screen.getByText(/no tiene actualizador/)).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Actualizador' })).toBeNull();
  });

  it('atrasada: lista los pendientes y avisa que el actualizador está frenado', async () => {
    withStatus(overdue);
    renderApp('/configuracion/version');
    expect(await screen.findByText('Quedó atrasada.')).toBeTruthy();
    expect(screen.getByText(/Cambio de ejemplo/)).toBeTruthy();
    expect(screen.getByText('Se muestran 1.')).toBeTruthy();
    expect(screen.getByText(/ahorro de energía/)).toBeTruthy();
    expect(screen.getByText(/falló y quedó la versión anterior\./)).toBeTruthy();
    expect(screen.getByText(/Commit que falló/)).toBeTruthy();
  });

  it('muestra por qué no se pudo comparar', async () => {
    withStatus({ ...upToDate, state: 'unknown', remote: { ok: false, message: 'Sin GitHub.' } });
    renderApp('/configuracion/version');
    expect(await screen.findByText('No se pudo comprobar.')).toBeTruthy();
    expect(screen.getByText('Sin GitHub.')).toBeTruthy();
  });

  it('muestra el error del gateway y deja repetir', async () => {
    const fetchMock = fakeGateway({
      'GET /api/system/version': () => apiError(500, 'INTERNAL_ERROR'),
    });
    renderApp('/configuracion/version');
    expect(await screen.findByText('No se pudo comprobar la versión.')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Repetir el chequeo' }));
    const calls = fetchMock.mock.calls.filter(([url]) => url === '/api/system/version');
    expect(calls.length).toBe(2);
  });

  it('muestra la hora de la corrida diaria que informa el gateway', async () => {
    fakeGateway({
      'GET /api/system/version': () => jsonResponse({ ...overdue, state: 'pending' }),
      'GET /api/system/instance': () =>
        jsonResponse({ accessEnabled: false, publicHostname: null, updateTime: '02:15' }),
    });
    renderApp('/configuracion/version');
    expect(await screen.findByText(/a las 02:15/)).toBeTruthy();
  });
});
