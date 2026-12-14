import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { SprintMapNode, SprintMapRef } from '@atalaya/contracts';
import { describeApiError } from '../../api/errorMessages';
import { Button } from '../../components/Button';
import { buttonClass } from '../../components/buttonClass';
import { ErrorBox } from '../../components/ErrorBox';
import { MarkdownView } from '../../components/MarkdownView';
import { Spinner } from '../../components/Spinner';
import { useAsync } from '../../hooks/useAsync';
import { sprintMapApi, type RepoRef } from './api';
import { StoryActions, StoryEditor } from './edit/StoryEditor';
import type { Editing } from './edit/useEditing';
import { formatDate, timeAgo } from './format';
import { PHASE_BORDER, PHASE_FILL, phaseOf } from './status';

const TYPE_LABEL: Record<string, string> = {
  story: 'Historia',
  task: 'Tarea',
  bug: 'Error',
  epic: 'Épica',
  subtask: 'Subtarea',
  other: 'Otro',
};

const badge = 'inline-flex items-center rounded-xl border px-2 py-0.5 text-sm font-bold';

/** Lo que el mapa o el listado ya saben de una historia. */
type KnownState = { blocked: boolean; phase: SprintMapNode['phase'] };

/** El estado de una historia: «Bloqueada» si se la conoce así, y si no, el de Jira. */
export function StateBadge({
  status,
  node,
}: {
  status: { name: string; category: string } | null;
  node: KnownState | undefined;
}) {
  if (node?.blocked) {
    return (
      <span className={`${badge} border-text-900 bg-text-900 text-background-50`}>Bloqueada</span>
    );
  }
  if (!status) return null;
  const phase = node?.phase ?? phaseOf(status);
  return (
    <span className={`${badge} ${PHASE_FILL[phase ?? 'none']} ${PHASE_BORDER[phase ?? 'none']}`}>
      {status.name}
    </span>
  );
}

function LinkList({
  title,
  refs,
  nodes,
  onOpen,
  onRemove,
}: {
  title: string;
  refs: SprintMapRef[];
  nodes: Map<string, KnownState>;
  onOpen: (key: string) => void;
  /** Con edición: proponer quitar este bloqueo. */
  onRemove?: ((key: string) => void) | undefined;
}) {
  return (
    <div className="space-y-1">
      <h4 className="text-sm font-bold text-text-600">{title}</h4>
      {refs.length === 0 ? (
        <p className="text-text-600">Ninguna</p>
      ) : (
        <ul className="m-0 list-none p-0">
          {refs.map((ref) => (
            <li
              key={ref.key}
              className="flex items-center gap-2 border-b border-background-200 py-2"
            >
              <button
                type="button"
                onClick={() => onOpen(ref.key)}
                className="font-bold text-accent-600 hover:text-accent-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500"
              >
                {ref.key}
              </button>
              <span className="min-w-0 flex-1 break-words">
                {ref.title ?? 'Sin acceso al detalle'}
              </span>
              <StateBadge status={ref.status} node={nodes.get(ref.key)} />
              {onRemove && (
                <button
                  type="button"
                  aria-label={`Quitar el bloqueo con ${ref.key}`}
                  onClick={() => onRemove(ref.key)}
                  className={buttonClass('ghost', '', 'small')}
                >
                  Quitar
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

interface Props {
  repo: RepoRef;
  storyKey: string;
  nodes: Map<string, KnownState>;
  onOpen: (key: string) => void;
  /** `restoreFocus`: devolver el foco al nodo (no al cerrar con un click en otra parte). */
  onClose: (restoreFocus: boolean) => void;
  editing: Editing;
}

/** Alto de la barra de la plataforma si se asoma por arriba (sigue el scroll); si no, 0. */
const BAR_FALLBACK = 56;

function useBarBottom(): number {
  const read = () => {
    const bar = document.querySelector('header');
    if (!bar) return BAR_FALLBACK;
    return Math.max(0, Math.round(bar.getBoundingClientRect().bottom));
  };
  const [top, setTop] = useState(read);
  useLayoutEffect(() => {
    const update = () => setTop(read());
    update();
    window.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', update);
    return () => {
      window.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
    };
  }, []);
  return top;
}

/**
 * Detalle de una historia, en un panel a la derecha. Lee de Jira y, con la escritura habilitada,
 * propone cambios que se aplican desde la vista previa.
 */
export function StoryPanel({ repo, storyKey, nodes, onOpen, onClose, editing }: Props) {
  // Tras aplicar un cambio se vuelve a leer la historia.
  const detail = useAsync(
    (signal) => sprintMapApi.issue(repo, storyKey, signal),
    [repo.owner, repo.name, storyKey, editing.version],
  );
  // La historia cuyos campos se están editando: al pasar a otra se deja de editar.
  const [editedKey, setEditedKey] = useState<string | null>(null);
  const isEditing = editedKey === storyKey;
  const { clearFailure } = editing;
  useEffect(() => {
    setEditedKey(null);
    clearFailure();
  }, [editing.version, storyKey, clearFailure]);
  const stopEditing = () => {
    setEditedKey(null);
    clearFailure();
  };
  const top = useBarBottom();
  const closeRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    // Con un diálogo abierto, las teclas y los clicks son suyos.
    const modalOpen = () => document.querySelector('[aria-modal="true"]') !== null;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || modalOpen()) return;
      if (event.target instanceof Element && event.target.closest('input, textarea, select'))
        return;
      onCloseRef.current(true);
    };
    // Un click fuera del panel lo cierra; sobre otro nodo se abre ese, y la barra del diagrama no lo cierra.
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target;
      if (!(target instanceof Element) || modalOpen()) return;
      // Un click afuera no descarta lo que se está escribiendo.
      if (panelRef.current?.querySelector('form')) return;
      if (
        panelRef.current?.contains(target) ||
        target.closest('[data-node-key], [data-keep-detail]')
      )
        return;
      onCloseRef.current(false);
    };
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('mousedown', onPointerDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('mousedown', onPointerDown);
    };
  }, []);

  // Al abrir (y al pasar a otra historia) el foco entra al panel.
  useEffect(() => {
    closeRef.current?.focus();
  }, [storyKey]);

  const data = detail.data?.issue.key === storyKey ? detail.data : null;
  const issue = data?.issue;

  return (
    <aside
      ref={panelRef}
      role="dialog"
      aria-label={`Detalle de ${storyKey}`}
      style={{ top }}
      data-story-panel
      // Enfocable: tras un click en su contenido, las flechas lo desplazan.
      tabIndex={-1}
      className="scrollbar-none focus:outline-none fixed bottom-0 right-0 z-40 flex w-full max-w-[30rem] flex-col gap-6 overflow-y-auto border-l border-background-200 bg-background-100 p-6 shadow-sm"
    >
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-bold">{storyKey}</span>
            {issue && (
              <>
                <span className={`${badge} border-background-300 bg-background-200 text-text-800`}>
                  {TYPE_LABEL[issue.type] ?? 'Otro'}
                </span>
                <StateBadge status={issue.status} node={nodes.get(storyKey)} />
              </>
            )}
          </div>
          {issue && (
            <h2 className="break-words font-heading text-2xl font-bold">{issue.summary}</h2>
          )}
        </div>
        <button
          ref={closeRef}
          data-panel-close
          type="button"
          aria-label="Cerrar"
          title="Cerrar"
          onClick={() => onClose(true)}
          className={buttonClass('ghost')}
        >
          <span aria-hidden="true">✕</span>
        </button>
      </div>

      {detail.error && !data && (
        <ErrorBox title="No se pudo leer la historia">
          <p>{describeApiError(detail.error)}</p>
          <Button variant="secondary" className="mt-2" onClick={detail.reload}>
            Reintentar
          </Button>
        </ErrorBox>
      )}
      {detail.loading && !data && <Spinner label="Leyendo la historia de Jira…" />}

      {data && issue && editing.enabled && !isEditing && (
        <StoryActions
          detail={data}
          editing={editing}
          onEdit={() => {
            clearFailure();
            setEditedKey(storyKey);
          }}
        />
      )}
      {editing.failure && !isEditing && !editing.form && (
        <ErrorBox title="No se pudo preparar el cambio">
          <p>{describeApiError(editing.failure)}</p>
        </ErrorBox>
      )}

      {data && issue && isEditing && (
        <StoryEditor repo={repo} detail={data} editing={editing} onCancel={stopEditing} />
      )}

      {data && issue && !isEditing && (
        <>
          <dl className="m-0 grid grid-cols-2 gap-x-4 gap-y-3">
            <Field label="Puntos">{issue.points ?? 'Sin estimar'}</Field>
            <Field label="Responsable">{issue.assignee?.name ?? 'Sin responsable'}</Field>
            <Field label="Épica">
              {data.epic ? (
                <>
                  <a
                    href={data.epic.url ?? undefined}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-accent-600 hover:text-accent-700"
                  >
                    {data.epic.key}
                  </a>{' '}
                  {data.epic.title}
                </>
              ) : (
                'Sin épica'
              )}
            </Field>
            <Field label="Sprint">{data.sprint?.name ?? 'Ninguno'}</Field>
            <Field label="Etiquetas">
              {issue.labels.length > 0 ? issue.labels.join(' · ') : 'Ninguna'}
            </Field>
            <Field label="Creada">{formatDate(issue.createdAt)}</Field>
            <Field label="Actualizada">{formatDate(issue.updatedAt)}</Field>
          </dl>

          <section className="space-y-2">
            <h3 className="font-heading text-xl font-bold">Vínculos</h3>
            <LinkList
              title="Bloqueada por"
              refs={data.blockedBy}
              nodes={nodes}
              onOpen={onOpen}
              onRemove={
                editing.enabled
                  ? (from) => void editing.propose({ type: 'remove_link', from, to: storyKey })
                  : undefined
              }
            />
            <LinkList
              title="Bloquea a"
              refs={data.blocking}
              nodes={nodes}
              onOpen={onOpen}
              onRemove={
                editing.enabled
                  ? (to) => void editing.propose({ type: 'remove_link', from: storyKey, to })
                  : undefined
              }
            />
          </section>

          <section className="space-y-3">
            <h3 className="font-heading text-xl font-bold">Descripción</h3>
            {issue.description ? (
              <MarkdownView imagesAsLinks taskCheckboxes>
                {issue.description}
              </MarkdownView>
            ) : (
              <p className="text-text-600">Sin descripción.</p>
            )}
          </section>

          <div className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t border-background-200 pt-4">
            <span className="text-sm text-text-600">
              Leído de Jira {timeAgo(data.readAt, Date.now())}
              {!editing.enabled && ' · solo lectura'}
              {data.stale && ' · Jira no respondió: es la última lectura guardada'}
            </span>
            <a
              href={issue.url}
              target="_blank"
              rel="noopener noreferrer"
              className="font-bold text-accent-600 hover:text-accent-700"
            >
              Abrir en Jira
            </a>
          </div>
        </>
      )}
    </aside>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-sm text-text-600">{label}</dt>
      <dd className="m-0 break-words">{children}</dd>
    </div>
  );
}
