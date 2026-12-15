import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { jsonResponse } from '../../test-gateway';
import { API, fakeMatrix, fakeScan, traceMatrixGateway } from './fixtures.test-data';
import { useTraceMatrix } from './useTraceMatrix';

afterEach(() => vi.unstubAllGlobals());

const demo = { owner: 'octo-ejemplo', name: 'demo' };
const otro = { owner: 'octo-ejemplo', name: 'otro' };
const running = { matrixId: 2, repo: 'octo-ejemplo/demo', startedAt: '2026-12-15T11:00:00.000Z' };

describe('useTraceMatrix', () => {
  it('al cambiar de repositorio con un escaneo en curso empieza de cero', async () => {
    let release: (() => void) | undefined;
    const gate = new Promise<void>((resolve) => (release = resolve));
    traceMatrixGateway({
      [`GET ${API}/matrices/latest?repo=octo-ejemplo%2Fotro`]: async () => {
        await gate;
        return jsonResponse(null);
      },
      [`POST ${API}/matrices`]: () =>
        jsonResponse({ ...running, scope: fakeMatrix().scope, status: 'running' }, 202),
      [`GET ${API}/matrices/2`]: () =>
        jsonResponse({ ...running, scope: fakeMatrix().scope, status: 'running' }),
      [`GET ${API}/scans/1`]: () => jsonResponse(fakeScan()),
    });
    const { result, rerender } = renderHook(({ repo }) => useTraceMatrix(repo), {
      initialProps: { repo: demo },
    });
    await waitFor(() => expect(result.current.state.matrix).not.toBeNull());
    act(() => void result.current.scan());
    await waitFor(() => expect(result.current.state.scanning).toBe(true));

    rerender({ repo: otro });
    // Mientras carga el otro repositorio no queda nada del anterior.
    expect(result.current.state.matrix).toBeNull();
    expect(result.current.state.scanning).toBe(false);
    expect(result.current.state.failure).toBeNull();
    release?.();
    await waitFor(() => expect(result.current.state.loading).toBe(false));
    expect(result.current.state.matrix).toBeNull();
    expect(result.current.state.scanning).toBe(false);
  });
});
