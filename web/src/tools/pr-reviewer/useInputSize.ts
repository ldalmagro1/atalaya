import { useCallback, useEffect, useRef, useState } from 'react';
import { reviewerApi, type RepoRef } from './api';

export interface InputSize {
  headSha: string;
  warnChars: number;
  baseChars: number;
  /** Tamaño de cada archivo ya medido. */
  files: ReadonlyMap<string, number>;
}

export interface InputSizeState {
  size: InputSize | null;
  error: Error | null;
  retry: () => void;
}

/**
 * Mide el pedido: primero los archivos que se revisan por defecto y, a medida que se marcan otros,
 * solo los que faltan, para no leer de GitHub lo que no se va a revisar.
 */
export function useInputSize(repo: RepoRef, number: number, selected: string[]): InputSizeState {
  const [size, setSize] = useState<InputSize | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const [attempt, setAttempt] = useState(0);
  const missing = size ? selected.filter((file) => !size.files.has(file)) : [];
  const wanted = useRef(missing);
  wanted.current = missing;
  // Cambia solo cuando cambia lo que falta medir.
  const key = size ? JSON.stringify(missing) : 'inicial';

  useEffect(() => {
    setError(null);
    if (key === '[]') return;
    const controller = new AbortController();
    const files = key === 'inicial' ? undefined : wanted.current;
    reviewerApi.inputSize(repo, number, files ? { files } : {}, controller.signal).then(
      (result) => {
        if (controller.signal.aborted) return;
        setSize((current) => {
          const measured = new Map(current?.files);
          // Lo pedido que no vino ya no está en el PR: no suma.
          for (const file of files ?? []) measured.set(file, 0);
          for (const file of result.files) measured.set(file.filename, file.chars);
          return {
            headSha: current?.headSha ?? result.headSha,
            warnChars: result.warnChars,
            baseChars: current?.baseChars ?? result.baseChars,
            files: measured,
          };
        });
      },
      (reason: unknown) => {
        if (controller.signal.aborted) return;
        setError(reason instanceof Error ? reason : new Error(String(reason)));
      },
    );
    return () => controller.abort();
  }, [repo.owner, repo.name, number, key, attempt]);

  const retry = useCallback(() => setAttempt((value) => value + 1), []);
  return { size, error, retry };
}
