import { useCallback, useEffect, useRef, useState } from 'react';
import type { SprintMap } from '@atalaya/contracts';
import { sprintMapApi, type RepoRef } from './api';
import { isOlderThan } from './format';

export type MapState =
  | { status: 'loading' }
  | { status: 'error'; error: Error }
  | {
      status: 'ready';
      map: SprintMap;
      /** Se está volviendo a leer de Jira porque la instantánea era vieja. */
      refreshing: boolean;
      /** La relectura falló y se sigue mostrando la instantánea anterior. */
      refreshFailed: boolean;
    };

const asError = (reason: unknown) => (reason instanceof Error ? reason : new Error(String(reason)));

/**
 * Pide el mapa del sprint. Se abre con lo que el servicio tenga guardado y, si esa lectura tiene
 * más de `staleAfterMinutes`, se vuelve a pedir con `refresh` para que lea de Jira. Con una
 * instantánea reciente no se pide nada más.
 */
export function useSprintMap(repo: RepoRef, sprint: string, staleAfterMinutes: number) {
  const [state, setState] = useState<MapState>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const staleRef = useRef(staleAfterMinutes);
  staleRef.current = staleAfterMinutes;

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setState({ status: 'loading' });

    void (async () => {
      let first: SprintMap;
      try {
        first = await sprintMapApi.map(repo, sprint, false, signal);
      } catch (reason) {
        if (!signal.aborted) setState({ status: 'error', error: asError(reason) });
        return;
      }
      if (signal.aborted) return;
      if (!isOlderThan(first.readAt, staleRef.current, Date.now())) {
        setState({ status: 'ready', map: first, refreshing: false, refreshFailed: false });
        return;
      }
      setState({ status: 'ready', map: first, refreshing: true, refreshFailed: false });
      try {
        const fresh = await sprintMapApi.map(repo, sprint, true, signal);
        if (!signal.aborted) {
          setState({ status: 'ready', map: fresh, refreshing: false, refreshFailed: false });
        }
      } catch {
        if (!signal.aborted) {
          setState({ status: 'ready', map: first, refreshing: false, refreshFailed: true });
        }
      }
    })();

    return () => controller.abort();
  }, [repo.owner, repo.name, sprint, attempt]);

  const reload = useCallback(() => setAttempt((value) => value + 1), []);

  /** Vuelve a leer de Jira sin quitar el mapa de la vista (tras aplicar un cambio). */
  const latest = useRef(0);
  const sprintRef = useRef(sprint);
  sprintRef.current = sprint;
  const refresh = useCallback(() => {
    const request = ++latest.current;
    const current = () => latest.current === request && sprintRef.current === sprint;
    sprintMapApi.map(repo, sprint, true).then(
      (map) => {
        if (current()) {
          setState({ status: 'ready', map, refreshing: false, refreshFailed: false });
        }
      },
      () => {
        if (current()) {
          setState((previous) =>
            previous.status === 'ready' ? { ...previous, refreshFailed: true } : previous,
          );
        }
      },
    );
  }, [repo.owner, repo.name, sprint]);

  return { state, reload, refresh };
}
