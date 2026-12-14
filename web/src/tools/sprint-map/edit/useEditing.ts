import { useCallback, useMemo, useRef, useState } from 'react';
import {
  BLOCK_CYCLE,
  type BacklogChange,
  type Repo,
  type SprintMapAction,
} from '@atalaya/contracts';
import { api, ApiRequestError } from '../../../api/client';
import { useAsync } from '../../../hooks/useAsync';
import { sprintMapApi } from '../api';
import { pendingBlocks } from './pending';

/** Qué formulario está abierto. */
export type EditForm =
  { kind: 'create' } | { kind: 'assign'; key: string } | { kind: 'block'; key: string } | null;

const NO_CHANGES: BacklogChange[] = [];

/**
 * La edición desde el mapa (ATAL-78): pide al servicio que arme el cambio, abre la vista previa y
 * sigue los pendientes. Nada se escribe en Jira fuera de `ChangePreviewDialog`.
 */
export function useEditing(repo: Repo, onApplied: () => void) {
  const jira = repo.config.jira;
  const enabled = jira?.writeEnabled === true;
  const [tick, setTick] = useState(0);
  const [version, setVersion] = useState(0);
  const [form, setForm] = useState<EditForm>(null);
  const [changeId, setChangeId] = useState<number | null>(null);
  const [cycle, setCycle] = useState<{ action: SprintMapAction; message: string } | null>(null);
  const [failure, setFailure] = useState<Error | null>(null);
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);

  // Los pendientes son un complemento del mapa: si no se pueden leer, el mapa sigue igual.
  const history = useAsync(
    async (signal) => (jira ? api.backlogChanges(repo.id, signal) : null),
    [repo.id, Boolean(jira), tick],
  );
  const pending = useMemo(
    () => history.data?.changes.filter((change) => change.status === 'pending') ?? NO_CHANGES,
    [history.data],
  );
  const pendingRef = useRef(pending);
  pendingRef.current = pending;

  const reload = useCallback(() => setTick((value) => value + 1), []);

  const propose = useCallback(
    async (action: SprintMapAction, acceptCycle = false) => {
      // Una tecla repetida no registra dos veces el mismo cambio.
      if (sending.current) return;
      sending.current = true;
      setBusy(true);
      setFailure(null);
      setCycle(null);
      try {
        const created = await sprintMapApi.propose(repo, {
          action,
          ...(action.type === 'add_link'
            ? { acceptCycle, pendingBlocks: pendingBlocks(pendingRef.current) }
            : {}),
        });
        setForm(null);
        setChangeId(created.id);
      } catch (error) {
        if (error instanceof ApiRequestError && error.code === BLOCK_CYCLE) {
          setForm(null);
          setCycle({ action, message: error.message });
        } else {
          setFailure(error instanceof Error ? error : new Error(String(error)));
        }
      } finally {
        sending.current = false;
        setBusy(false);
      }
    },
    [repo],
  );

  const openForm = useCallback((next: EditForm) => {
    setFailure(null);
    setForm(next);
  }, []);
  const closeForm = useCallback(() => openForm(null), [openForm]);
  const dismissCycle = useCallback(() => setCycle(null), []);
  const clearFailure = useCallback(() => setFailure(null), []);

  /** Cerrar sin aplicar deja el cambio pendiente. */
  const closePreview = useCallback(() => {
    setChangeId(null);
    reload();
  }, [reload]);

  const changed = useCallback(
    (change: BacklogChange) => {
      reload();
      if (change.status === 'discarded') return;
      setVersion((value) => value + 1);
      onApplied();
    },
    [reload, onApplied],
  );

  const own = useCallback(
    (key: string) => key.startsWith(`${jira?.projectKey}-`),
    [jira?.projectKey],
  );

  return {
    enabled,
    own,
    pending,
    /** Sube cada vez que se aplica un cambio: quien lee de Jira vuelve a leer. */
    version,
    form,
    openForm,
    closeForm,
    propose,
    busy,
    failure,
    clearFailure,
    cycle,
    dismissCycle,
    changeId,
    openPreview: setChangeId,
    closePreview,
    changed,
  };
}

export type Editing = ReturnType<typeof useEditing>;
