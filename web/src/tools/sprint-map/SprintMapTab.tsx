import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { SprintMapSettings, type Repo, type TaskSprint } from '@atalaya/contracts';
import { describeApiError } from '../../api/errorMessages';
import { Button } from '../../components/Button';
import { buttonClass } from '../../components/buttonClass';
import { ErrorBox } from '../../components/ErrorBox';
import { Notice } from '../../components/Notice';
import { Spinner } from '../../components/Spinner';
import { sprintMapApi } from './api';
import { warningText } from './format';
import { EMPTY_QUERY, IssueList } from './IssueList';
import { ActionsCard, RisksCard } from './Cards';
import { Diagram } from './Diagram';
import { EditDialogs } from './edit/EditDialogs';
import { withPending } from './edit/pending';
import { neighbor, useShortcuts } from './edit/shortcuts';
import { useEditing } from './edit/useEditing';
import { highlighted, type ActionList, type Focus } from './highlight';
import { layoutDiagram, type GroupBy } from './layout';
import { TOOL_ID } from './paths';
import { SprintHeader } from './SprintHeader';
import { ACTIVE_SPRINT, SprintPicker } from './SprintPicker';
import { StoryPanel } from './StoryPanel';
import { SummaryModal } from './SummaryModal';
import { useSprintMap } from './useSprintMap';
import { useSummary } from './useSummary';
import { ViewSwitch, type View } from './ViewSwitch';

const LIST_LABEL: Record<ActionList, string> = {
  blocked: 'Bloqueadas',
  ready: 'Listas para empezar',
  unestimated: 'Sin estimar',
  unassigned: 'Sin responsable',
};

export function SprintMapTab({ repo }: { repo: Repo }) {
  const settings = useMemo(() => {
    const raw = (repo as { toolsResolved?: Record<string, { settings?: unknown }> })
      .toolsResolved?.[TOOL_ID]?.settings;
    const parsed = SprintMapSettings.safeParse(raw ?? {});
    return parsed.success ? parsed.data : SprintMapSettings.parse({});
  }, [repo]);

  const [view, setView] = useState<View>('sprint');
  const [listQuery, setListQuery] = useState(EMPTY_QUERY);
  const [sprint, setSprint] = useState(ACTIVE_SPRINT);
  const [group, setGroup] = useState<GroupBy>('none');
  const [focus, setFocus] = useState<Focus | null>(null);
  const [sprints, setSprints] = useState<TaskSprint[]>([]);
  const container = useRef<HTMLDivElement>(null);
  const { state, reload, refresh } = useSprintMap(repo, sprint, settings.staleAfterMinutes);
  const editing = useEditing(repo, refresh);

  // La lista de sprints solo alimenta el selector: si falla, queda el activo.
  useEffect(() => {
    const controller = new AbortController();
    sprintMapApi.sprints(repo, controller.signal).then(
      (response) => setSprints(response.sprints),
      () => undefined,
    );
    return () => controller.abort();
  }, [repo.owner, repo.name]);

  const changeSprint = (next: string) => {
    setSprint(next);
    setFocus(null);
  };

  const map = state.status === 'ready' ? state.map : null;
  const pending = useMemo(
    () => (map ? withPending(map, editing.pending) : null),
    [map, editing.pending],
  );
  const summary = useSummary(repo, map?.header.sprint.id ?? null, map?.readAt ?? null);
  const [summaryOpen, setSummaryOpen] = useState(false);
  // Al cerrar se vuelve a consultar: Claude pudo guardar un resumen mientras estaba abierto.
  const closeSummary = () => {
    setSummaryOpen(false);
    summary.reload();
  };
  const nodes = useMemo(() => new Map((map?.nodes ?? []).map((node) => [node.key, node])), [map]);
  const highlight = useMemo(() => (map ? highlighted(map, focus) : null), [map, focus]);
  const storyKey = focus?.kind === 'story' ? focus.key : null;

  const focusRef = useRef(focus);
  focusRef.current = focus;
  const closePanel = useCallback((restoreFocus: boolean) => {
    const open = focusRef.current;
    setFocus(null);
    if (!restoreFocus || open?.kind !== 'story') return;
    // El foco vuelve al nodo, si el mapa lo dibuja.
    const nodeButtons = container.current?.querySelectorAll<HTMLElement>('[data-node-key]') ?? [];
    Array.from(nodeButtons)
      .find((button) => button.dataset.nodeKey === open.key)
      ?.focus();
  }, []);

  const openStory = useCallback((key: string) => setFocus({ kind: 'story', key }), []);
  const toggleList = useCallback(
    (list: ActionList) =>
      setFocus((current) =>
        current?.kind === 'list' && current.list === list ? null : { kind: 'list', list },
      ),
    [],
  );

  // Los atajos valen sobre la historia seleccionada en el mapa.
  const positions = useMemo(
    () => (pending ? layoutDiagram(pending.map, group).positions : null),
    [pending, group],
  );
  const shortcutKey = view === 'sprint' && editing.enabled ? storyKey : null;
  useShortcuts(
    shortcutKey && positions
      ? {
          onPoints: (position) => {
            if (!editing.own(shortcutKey)) return;
            const points = position === null ? null : settings.pointsScale[position - 1];
            // Una tecla sin valor en la escala no hace nada.
            if (points === undefined) return;
            void editing.propose({ type: 'update', key: shortcutKey, changes: { points } });
          },
          onAssign: () => {
            if (editing.own(shortcutKey)) editing.openForm({ kind: 'assign', key: shortcutKey });
          },
          onArrow: (arrow) => {
            const next = neighbor(positions, shortcutKey, arrow);
            if (!next || pending?.ghosts.has(next)) return false;
            openStory(next);
            return true;
          },
        }
      : null,
  );

  const readOnlyReason = repo.config.jira && !editing.enabled && (
    <p className="text-sm text-text-600">
      Solo lectura: la escritura en Jira está deshabilitada para este repositorio.{' '}
      <Link
        to={`/repos/${repo.id}/settings`}
        className="text-accent-600 hover:text-accent-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500"
      >
        Habilítala en la configuración
      </Link>
      .
    </p>
  );
  const dialogs = <EditDialogs repo={repo} editing={editing} stories={map?.nodes ?? []} />;

  const note =
    focus?.kind === 'story' && highlight
      ? `Cadena de ${focus.key} resaltada: lo que la bloquea y lo que espera por ella.`
      : focus?.kind === 'list' && highlight
        ? `${LIST_LABEL[focus.list]}: ${highlight.size} resaltadas.`
        : null;

  // Cada vista monta su propia barra: tras cambiar, el foco vuelve al botón elegido.
  const switched = useRef(false);
  useLayoutEffect(() => {
    if (!switched.current) return;
    switched.current = false;
    document.querySelector<HTMLElement>('[data-view-switch] [aria-pressed="true"]')?.focus();
  }, [view]);
  const changeView = (next: View) => {
    if (next === view) return;
    switched.current = true;
    setView(next);
    setFocus(null);
  };
  const viewSwitch = <ViewSwitch view={view} onView={changeView} />;

  // El listado es de todo el proyecto: no depende del sprint ni de que el mapa se haya podido armar.
  if (view === 'list') {
    return (
      <>
        <IssueList
          repo={repo}
          query={listQuery}
          onQuery={setListQuery}
          staleAfterMinutes={settings.staleAfterMinutes}
          toolbarStart={viewSwitch}
          editing={editing}
        />
        {dialogs}
      </>
    );
  }

  if (state.status !== 'ready') {
    // El selector sigue a la vista: si el sprint elegido falla se puede elegir otro o volver al activo.
    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          {viewSwitch}
          <SprintPicker sprints={sprints} sprint={sprint} onSprint={changeSprint} />
        </div>
        {state.status === 'loading' ? (
          <Spinner label="Leyendo el sprint…" />
        ) : (
          <ErrorBox title="No se pudo cargar el mapa del sprint">
            <p>{describeApiError(state.error)}</p>
            <Button variant="secondary" className="mt-2" onClick={reload}>
              Reintentar
            </Button>
          </ErrorBox>
        )}
      </div>
    );
  }

  const { map: current } = state;
  // Con el mapa listo siempre hay vista de pendientes.
  const drawn = pending!;
  const warnings = current.warnings.map(warningText);
  return (
    <div ref={container}>
      <div
        // Con el panel abierto, la página se corre para que el mapa no quede tapado.
        className={`space-y-6 ${storyKey ? 'mr-[max(0px,calc(30rem-(100vw-100%)/2))]' : ''}`}
      >
        <SprintHeader
          header={current.header}
          sprints={sprints}
          sprint={sprint}
          onSprint={changeSprint}
          refreshing={state.refreshing}
          action={
            summary.latest && (
              // El diálogo reemplaza al panel. Se cierra en el click y no en el `mousedown`: si la
              // página se corriera antes, el botón se movería y el click se perdería.
              <Button
                data-keep-detail
                onClick={() => {
                  if (storyKey) setFocus(null);
                  setSummaryOpen(true);
                }}
              >
                {summary.latest.summary ? 'Ver resumen' : 'Generar resumen del sprint con Claude'}
              </Button>
            )
          }
        />
        {summary.error && (
          <Notice
            variant="warning"
            action={
              <Button variant="secondary" data-keep-detail onClick={summary.reload}>
                Reintentar
              </Button>
            }
          >
            No se pudo consultar el resumen del sprint.
          </Notice>
        )}
        {state.refreshFailed && (
          <Notice variant="warning">
            No se pudo actualizar desde Jira: se muestra la última lectura guardada.
          </Notice>
        )}
        {current.stale && !state.refreshFailed && (
          <Notice variant="warning">
            Jira no respondió: se muestra la última lectura guardada.
          </Notice>
        )}
        {warnings.map((warning) => (
          <Notice key={warning} variant="info">
            {warning}
          </Notice>
        ))}
        {readOnlyReason}
        {editing.failure && !storyKey && !editing.form && (
          <ErrorBox title="No se pudo preparar el cambio">
            <p>{describeApiError(editing.failure)}</p>
            <Button variant="secondary" className="mt-2" onClick={editing.clearFailure}>
              Cerrar
            </Button>
          </ErrorBox>
        )}
        {drawn.count > 0 && (
          <Notice
            variant="info"
            action={
              <Link
                to={`/repos/${repo.id}/backlog-changes`}
                data-keep-detail
                className={buttonClass('secondary')}
              >
                Revisar
              </Link>
            }
          >
            {drawn.count === 1
              ? 'Hay 1 cambio sin aplicar sobre este sprint: se dibuja punteado.'
              : `Hay ${drawn.count} cambios sin aplicar sobre este sprint: se dibujan punteados.`}
          </Notice>
        )}
        <Diagram
          map={drawn.map}
          pending={drawn}
          editing={editing.enabled ? editing : undefined}
          group={group}
          onGroup={setGroup}
          highlight={highlight}
          highlightNote={note}
          selectedKey={storyKey}
          onSelect={openStory}
          toolbarStart={viewSwitch}
        />
        <section className="grid grid-cols-[repeat(auto-fit,minmax(17.5rem,1fr))] items-stretch gap-6">
          <ActionsCard
            map={current}
            active={focus?.kind === 'list' ? focus.list : null}
            onToggle={toggleList}
          />
          <RisksCard map={current} />
        </section>
      </div>
      {summaryOpen && summary.latest && (
        <SummaryModal
          latest={summary.latest}
          sprintName={current.header.sprint.name}
          pointsOf={(key) => nodes.get(key)?.points ?? null}
          repo={`${repo.owner}/${repo.name}`}
          sprint={sprint}
          onKey={(key) => {
            closeSummary();
            openStory(key);
          }}
          onClose={closeSummary}
        />
      )}
      {storyKey && (
        <StoryPanel
          repo={repo}
          storyKey={storyKey}
          nodes={nodes}
          onOpen={openStory}
          onClose={closePanel}
          editing={editing}
        />
      )}
      {dialogs}
    </div>
  );
}
