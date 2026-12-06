import { Fragment, useState } from 'react';
import { Link, Navigate, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import type { BacklogChange, ChangePreview } from '@atalaya/contracts';
import { api } from '../api/client';
import { describeApiError } from '../api/errorMessages';
import { Badge } from '../components/Badge';
import { Button } from '../components/Button';
import { Card } from '../components/Card';
import { ChangePreviewDialog, ChangeResults } from '../components/ChangePreviewDialog';
import { ErrorBox } from '../components/ErrorBox';
import { Modal } from '../components/Modal';
import { Notice } from '../components/Notice';
import { Spinner } from '../components/Spinner';
import { buttonClass } from '../components/buttonClass';
import { STATUS_LABEL, describeOp } from '../components/backlogChangeLabels';
import { useAsync } from '../hooks/useAsync';
import { parseRepoId } from '../hooks/usePlatform';
import { NotFoundPage } from './NotFoundPage';
import { RepoLoadError, repoNotFound } from './repoLoad';

const dateTime = new Intl.DateTimeFormat('es', { dateStyle: 'medium', timeStyle: 'short' });
const formatDate = (value: string): string => {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : dateTime.format(date);
};

const cell = 'border-b border-background-200 px-3 py-2 align-middle';
const linkClass =
  'text-accent-600 hover:text-accent-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500';

/** Se puede deshacer lo que se aplicó, también si quedó una operación por deshacer. */
const undoable = (change: BacklogChange) =>
  change.status === 'applied' || change.status === 'partially_applied';

/** Ruta de la página de un repositorio, con el cambio a abrir si lo hay. */
export const backlogChangesPath = (repoId: number, changeId?: number) =>
  `/repos/${repoId}/backlog-changes${changeId ? `?change=${changeId}` : ''}`;

function UndoDialog({
  change,
  onClose,
  onDone,
}: {
  change: BacklogChange;
  onClose: () => void;
  onDone: () => void;
}) {
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<BacklogChange | null>(null);
  const [failure, setFailure] = useState<Error | null>(null);

  async function undo() {
    setRunning(true);
    setFailure(null);
    try {
      setResult(await api.undoBacklogChange(change.id));
      onDone();
    } catch (error) {
      setFailure(error instanceof Error ? error : new Error(String(error)));
    } finally {
      setRunning(false);
    }
  }

  // Lo que se revierte: lo aplicado, lo que falló al deshacer (se reintenta) y lo sin confirmar; los issues creados no.
  const applied = change.ops.filter(
    (op, index) =>
      op.type !== 'create_issue' &&
      ['applied', 'undo_failed', 'unconfirmed'].includes(change.results[index]?.status ?? ''),
  );
  return (
    <Modal open title="Deshacer cambios en Jira" onClose={onClose}>
      <div className="space-y-4">
        <p className="break-words font-bold">{change.title}</p>
        {result ? (
          <>
            <Notice variant={result.status === 'undone' ? 'success' : 'error'}>
              {result.status === 'undone'
                ? 'Los cambios se deshicieron en Jira.'
                : 'Algo no se pudo deshacer: lo que sigue aplicado se puede reintentar.'}
            </Notice>
            <ChangeResults change={result} />
          </>
        ) : (
          <>
            <p>Se van a revertir en Jira, en orden inverso, estas operaciones:</p>
            <ul className="list-disc space-y-1 pl-5">
              {applied.map((op, index) => (
                <li key={index} className="break-words">
                  {describeOp(op)}
                </li>
              ))}
            </ul>
            <p className="text-text-600">
              Si alguien cambió después lo que se editó, el vínculo, el sprint o el estado, esa
              operación no se pisa y queda para reintentar. Los issues creados no se deshacen: hay
              que borrarlos en Jira.
            </p>
          </>
        )}
        {failure && <ErrorBox title="No se pudo deshacer">{describeApiError(failure)}</ErrorBox>}
        <div className="flex flex-wrap items-center justify-end gap-3">
          {result ? (
            <Button onClick={onClose}>Cerrar</Button>
          ) : (
            <>
              <Button variant="secondary" onClick={onClose}>
                Cancelar
              </Button>
              <Button variant="danger" disabled={running} onClick={() => void undo()}>
                {running ? 'Deshaciendo…' : 'Deshacer en Jira'}
              </Button>
            </>
          )}
        </div>
      </div>
    </Modal>
  );
}

/**
 * Historial de los cambios que las herramientas propusieron sobre el backlog de Jira del
 * repositorio de la ruta, con el botón Deshacer. `?change=ID` abre la vista previa de ese cambio.
 */
export function BacklogChangesPage() {
  const id = parseRepoId(useParams().id);
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [reviewing, setReviewing] = useState<number | null>(
    parseRepoId(params.get('change') ?? ''),
  );
  const [undoing, setUndoing] = useState<BacklogChange | null>(null);
  const [open, setOpen] = useState<number | null>(null);

  // Pide su propia copia: así `writeEnabled` es el guardado ahora, no el de cuando se entró.
  const repoLoad = useAsync(async (signal) => (id === null ? null : api.repo(id, signal)), [id]);
  const repo = repoLoad.data && repoLoad.data.id === id ? repoLoad.data : null;
  const linked = repo?.config.jira != null;

  const history = useAsync(
    async (signal) => (id === null || !linked ? null : api.backlogChanges(id, signal)),
    [id, linked],
  );

  if (id === null) return repoNotFound;
  if (repoLoad.error) return <RepoLoadError error={repoLoad.error} onRetry={repoLoad.reload} />;
  if (!repo) return <Spinner label="Cargando el repositorio…" />;

  const closeReview = () => {
    setReviewing(null);
    const next = new URLSearchParams(params);
    next.delete('change');
    setParams(next, { replace: true });
  };
  // Un enlace de una herramienta puede traer un cambio de otro repositorio: se abre en el suyo.
  const onLoaded = (preview: ChangePreview) => {
    if (preview.repoId !== id) {
      navigate(backlogChangesPath(preview.repoId, preview.id), { replace: true });
    }
  };

  const writeEnabled = repo.config.jira?.writeEnabled === true;
  const changes = history.data?.changes ?? [];

  return (
    <div className="space-y-6">
      <header className="space-y-2">
        <Link to={`/repos/${repo.id}`} className={buttonClass('ghost', '-ml-3', 'medium')}>
          <span aria-hidden="true">←</span> Volver al repositorio
        </Link>
        <h1 className="text-2xl">Cambios al backlog</h1>
        <p className="text-text-600">
          Lo que las herramientas propusieron sobre el Jira de este repositorio. Nada se aplica
          solo: cada cambio se revisa y se confirma antes, y lo aplicado se puede deshacer cuando
          Jira lo permite.
        </p>
      </header>

      {!linked && (
        <Notice variant="info">
          Este repositorio no tiene un proyecto de Jira vinculado.{' '}
          <Link to={`/repos/${repo.id}/settings`} className={linkClass}>
            Vincúlalo en la configuración
          </Link>
          .
        </Notice>
      )}
      {linked && !writeEnabled && (
        <Notice variant="warning">
          La escritura en Jira está deshabilitada para este repositorio: no se puede aplicar ni
          deshacer nada.{' '}
          <Link to={`/repos/${repo.id}/settings`} className={linkClass}>
            Habilítala en la configuración
          </Link>
          .
        </Notice>
      )}

      {history.error && (
        <ErrorBox title="No se pudo cargar el historial">
          {describeApiError(history.error)}
        </ErrorBox>
      )}
      {linked && history.loading && !history.data && <Spinner label="Cargando el historial…" />}
      {history.data && changes.length === 0 && (
        <p className="text-text-600">
          Todavía no hay cambios propuestos para este repositorio. Aparecen aquí cuando una
          herramienta propone uno.
        </p>
      )}

      {changes.length > 0 && (
        <Card className="overflow-x-auto">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr>
                {['Fecha', 'Cambio', 'Estado', 'Acciones'].map((title) => (
                  <th
                    key={title}
                    scope="col"
                    className={`${cell} font-bold${title === 'Acciones' ? ' text-center' : title === 'Estado' ? ' w-px text-center' : ''}`}
                  >
                    {title}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {changes.map((change) => (
                <Fragment key={change.id}>
                  <tr className="hover:bg-background-200">
                    <td className={`${cell} text-text-600`}>{formatDate(change.createdAt)}</td>
                    <td className={`${cell} break-words`}>
                      {change.title}
                      <span className="block text-text-600">
                        {change.ops.length} {change.ops.length === 1 ? 'operación' : 'operaciones'}
                      </span>
                    </td>
                    <td className={`${cell} w-px text-center`}>
                      <Badge variant={STATUS_LABEL[change.status].variant}>
                        {STATUS_LABEL[change.status].text}
                      </Badge>
                    </td>
                    <td className={cell}>
                      <div className="flex flex-nowrap items-center justify-center gap-2 whitespace-nowrap">
                        {change.status === 'pending' && (
                          <Button onClick={() => setReviewing(change.id)}>Revisar</Button>
                        )}
                        {change.status !== 'pending' && (
                          <Button
                            variant="ghost"
                            aria-expanded={open === change.id}
                            onClick={() => setOpen(open === change.id ? null : change.id)}
                          >
                            {open === change.id ? 'Ocultar detalle' : 'Ver detalle'}
                          </Button>
                        )}
                        {undoable(change) && (
                          <Button
                            variant="ghost"
                            className="border border-text-900"
                            disabled={!writeEnabled}
                            title={
                              writeEnabled ? undefined : 'La escritura en Jira está deshabilitada'
                            }
                            onClick={() => setUndoing(change)}
                          >
                            Deshacer
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                  {open === change.id && (
                    <tr>
                      <td colSpan={4} className={`${cell} bg-background-50`}>
                        <div className="space-y-3">
                          {change.summary && (
                            <p className="whitespace-pre-wrap break-words">{change.summary}</p>
                          )}
                          <ChangeResults change={change} />
                        </div>
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
        </Card>
      )}

      {reviewing !== null && (
        <ChangePreviewDialog
          changeId={reviewing}
          onClose={closeReview}
          onChanged={() => history.reload()}
          onLoaded={onLoaded}
        />
      )}
      {undoing && (
        <UndoDialog change={undoing} onClose={() => setUndoing(null)} onDone={history.reload} />
      )}
    </div>
  );
}

/**
 * `/backlog-changes?change=ID`: la dirección que una herramienta da para revisar un cambio. Solo
 * conoce el cambio, así que averigua su repositorio y redirige a la página de ese repositorio.
 */
export function BacklogChangeLink() {
  const [params] = useSearchParams();
  const changeId = parseRepoId(params.get('change') ?? '');
  const { data, error, reload } = useAsync(
    async (signal) => (changeId === null ? null : api.backlogPreview(changeId, signal)),
    [changeId],
  );
  if (changeId === null) return <NotFoundPage />;
  if (error) {
    return (
      <ErrorBox title="No se pudo abrir el cambio">
        <p className="mb-2">{describeApiError(error)}</p>
        <Button variant="secondary" onClick={reload}>
          Reintentar
        </Button>
      </ErrorBox>
    );
  }
  if (!data) return <Spinner label="Buscando el cambio…" />;
  return <Navigate to={backlogChangesPath(data.repoId, data.id)} replace />;
}
