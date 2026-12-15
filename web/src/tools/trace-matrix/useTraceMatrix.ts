import { useCallback, useEffect, useRef, useState } from 'react';
import type { TraceMatrix, TraceScanSummary } from '@atalaya/contracts';
import { traceMatrixApi, type RepoRef } from './api';

export type DoneMatrix = Extract<TraceMatrix, { status: 'done' }>;

/** Lo que falló al escanear: un error del pedido o el de una matriz fallida. */
export interface ScanFailure {
  code: string;
  message: string;
}

export interface MatrixState {
  /** La matriz guardada se está leyendo por primera vez. */
  loading: boolean;
  /** No se pudo leer lo guardado. */
  loadError: Error | null;
  /** La última matriz terminada; `null` si el repositorio nunca se escaneó. */
  matrix: DoneMatrix | null;
  /** Hay un escaneo en curso: la matriz anterior sigue a la vista. */
  scanning: boolean;
  /** El último escaneo falló; la matriz guardada, si hay, sigue a la vista. */
  failure: ScanFailure | null;
  /** Rama y archivos de prueba del escaneo de la matriz, si se pudieron leer. */
  scan: TraceScanSummary | null;
}

const POLL_MS = 1000;
const asError = (reason: unknown) => (reason instanceof Error ? reason : new Error(String(reason)));
const sleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, ms);
    signal.addEventListener('abort', () => (clearTimeout(timer), resolve()), { once: true });
  });

/**
 * La matriz del repositorio. Se abre con lo que el servicio tenga guardado (no escanea nada);
 * `scan` pide un escaneo nuevo y consulta hasta que termina, sin quitar la matriz anterior.
 */
export function useTraceMatrix(repo: RepoRef) {
  const [state, setState] = useState<MatrixState>({
    loading: true,
    loadError: null,
    matrix: null,
    scanning: false,
    failure: null,
    scan: null,
  });
  const [attempt, setAttempt] = useState(0);
  const controller = useRef<AbortController | null>(null);

  const readScan = useCallback(async (matrix: DoneMatrix, signal: AbortSignal) => {
    try {
      const scan = await traceMatrixApi.scan(matrix.scanId, signal);
      return scan.status === 'done' ? scan.summary : null;
    } catch {
      return null;
    }
  }, []);

  useEffect(() => {
    const own = new AbortController();
    controller.current?.abort();
    controller.current = own;
    // Un escaneo en curso queda abortado: se empieza de cero para no mostrar datos de otro repo
    // ni dejar `scanning` atascado.
    setState({
      loading: true,
      loadError: null,
      matrix: null,
      scanning: false,
      failure: null,
      scan: null,
    });
    void (async () => {
      try {
        const matrix = await traceMatrixApi.latest(repo, own.signal);
        if (own.signal.aborted) return;
        const done = matrix?.status === 'done' ? matrix : null;
        setState((previous) => ({ ...previous, loading: false, matrix: done }));
        if (done) {
          const scan = await readScan(done, own.signal);
          if (!own.signal.aborted) setState((previous) => ({ ...previous, scan }));
        }
      } catch (reason) {
        if (!own.signal.aborted) {
          setState((previous) => ({ ...previous, loading: false, loadError: asError(reason) }));
        }
      }
    })();
    return () => own.abort();
  }, [repo.owner, repo.name, attempt, readScan]);

  const scan = useCallback(async () => {
    const own = new AbortController();
    controller.current?.abort();
    controller.current = own;
    const { signal } = own;
    setState((previous) => ({ ...previous, scanning: true, failure: null }));
    try {
      let matrix = await traceMatrixApi.start(repo, true);
      while (matrix.status === 'running') {
        await sleep(POLL_MS, signal);
        if (signal.aborted) return;
        matrix = await traceMatrixApi.get(matrix.matrixId, signal);
      }
      if (signal.aborted) return;
      if (matrix.status === 'failed') {
        setState((previous) => ({ ...previous, scanning: false, failure: matrix.error }));
        return;
      }
      const scanned = await readScan(matrix, signal);
      if (!signal.aborted) {
        setState((previous) => ({
          ...previous,
          scanning: false,
          matrix: matrix as DoneMatrix,
          scan: scanned,
        }));
      }
    } catch (reason) {
      if (signal.aborted) return;
      const error = asError(reason);
      const code = 'code' in error && typeof error.code === 'string' ? error.code : 'ERROR';
      setState((previous) => ({
        ...previous,
        scanning: false,
        failure: { code, message: error.message },
      }));
    }
  }, [repo.owner, repo.name, readScan]);

  const reload = useCallback(() => setAttempt((value) => value + 1), []);
  return { state, scan, reload };
}
