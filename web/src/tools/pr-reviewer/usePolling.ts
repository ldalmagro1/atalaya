import { useCallback, useEffect, useRef, useState } from 'react';

export interface PollingState<T> {
  data: T | null;
  /** El del último pedido; los datos anteriores se conservan. */
  error: Error | null;
  refresh: () => void;
}

/**
 * Pide `fn` al montar y cada `intervalMs` mientras la página está a la vista, sin superponer
 * pedidos. Al volver a verla pide enseguida.
 */
export function usePolling<T>(
  fn: (signal: AbortSignal) => Promise<T>,
  intervalMs: number,
): PollingState<T> {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const fnRef = useRef(fn);
  fnRef.current = fn;
  const runRef = useRef<() => void>(() => {});

  useEffect(() => {
    let current: AbortController | null = null;
    const run = () => {
      if (current) return;
      const own = new AbortController();
      current = own;
      fnRef
        .current(own.signal)
        .then(
          (result) => {
            if (own.signal.aborted) return;
            setData(result);
            setError(null);
          },
          (reason: unknown) => {
            if (own.signal.aborted) return;
            setError(reason instanceof Error ? reason : new Error(String(reason)));
          },
        )
        .finally(() => {
          if (current === own) current = null;
        });
    };
    const tick = () => {
      if (document.visibilityState === 'visible') run();
    };
    runRef.current = run;
    run();
    const timer = setInterval(tick, intervalMs);
    document.addEventListener('visibilitychange', tick);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', tick);
      current?.abort();
    };
  }, [intervalMs]);

  const refresh = useCallback(() => runRef.current(), []);
  return { data, error, refresh };
}
