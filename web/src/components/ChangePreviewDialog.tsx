import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  CREATED_NOT_MOVED,
  type BacklogChange,
  type ChangePreview,
  type PreviewOp,
} from '@atalaya/contracts';
import { api, ApiRequestError } from '../api/client';
import { describeApiError } from '../api/errorMessages';
import { useAsync } from '../hooks/useAsync';
import { Badge } from './Badge';
import { Button } from './Button';
import { ErrorBox } from './ErrorBox';
import { Modal } from './Modal';
import { Notice } from './Notice';
import { Spinner } from './Spinner';
import { describeOp, isWebUrl, RESULT_LABEL, STATUS_LABEL } from './backlogChangeLabels';

const cell = 'border-b border-background-200 px-3 py-2 align-top';
const linkClass =
  'text-accent-600 hover:text-accent-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500';

/** Un valor de Jira: texto, sin interpretarlo; vacío se muestra como «—». */
function Value({ text }: { text: string | null }) {
  if (text === null) return <span className="text-text-600">—</span>;
  return <span className="whitespace-pre-wrap break-words">{text}</span>;
}

function OpSection({ op }: { op: PreviewOp }) {
  return (
    <section className="space-y-2" aria-label={`Operación ${op.index + 1}`}>
      <h3 className="text-base">
        {op.index + 1}. {op.title}
      </h3>
      {op.conflictFields.length > 0 && (
        <Notice variant="error">
          Esto cambió en Jira desde que se propuso el cambio: {op.conflictFields.join(', ')}.
        </Notice>
      )}
      <div className="overflow-x-auto rounded-xl border border-background-200">
        <table className="w-full border-collapse text-left">
          <thead>
            <tr>
              <th scope="col" className={`${cell} w-1/5 font-bold`}>
                Campo
              </th>
              <th scope="col" className={`${cell} w-2/5 font-bold`}>
                Antes (en Jira ahora)
              </th>
              <th scope="col" className={`${cell} w-2/5 font-bold`}>
                Después
              </th>
            </tr>
          </thead>
          <tbody>
            {op.rows.map((row) => (
              <tr key={row.label}>
                <th scope="row" className={`${cell} font-normal text-text-600`}>
                  {row.label}
                </th>
                <td className={cell}>
                  <Value text={row.before} />
                </td>
                <td className={cell}>
                  <Value text={row.after} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

/** Lo que pasó con cada operación, también cuando se aplicó solo una parte. */
export function ChangeResults({ change }: { change: BacklogChange }) {
  return (
    <ol className="space-y-2">
      {change.results.map((result, index) => (
        <li key={index} className="flex flex-wrap items-start gap-2">
          <span className="text-text-600">{index + 1}.</span>
          <Badge variant={RESULT_LABEL[result.status].variant}>
            {RESULT_LABEL[result.status].text}
          </Badge>
          <span className="min-w-0 flex-1 break-words">
            {change.ops[index] && <span className="block">{describeOp(change.ops[index])}</span>}
            {change.ops[index]?.type === 'create_issue' && result.createdKey ? (
              result.createdUrl && isWebUrl(result.createdUrl) ? (
                <a
                  href={result.createdUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={linkClass}
                >
                  Issue creado: {result.createdKey}
                </a>
              ) : (
                <>Issue creado: {result.createdKey}</>
              )
            ) : null}
            {result.message ? <span className="block text-text-600">{result.message}</span> : null}
          </span>
        </li>
      ))}
    </ol>
  );
}

interface Props {
  changeId: number;
  onClose: () => void;
  /** Tras aplicar, para que quien abrió el diálogo actualice su historial. */
  onChanged?: (change: BacklogChange) => void;
  /** Cuando llega la vista previa: de ahí sale el repositorio del cambio. */
  onLoaded?: (preview: ChangePreview) => void;
}

/**
 * Vista previa de un cambio al backlog de Jira: qué operaciones, con su antes y su después, y los
 * conflictos con lo que cambió en Jira. Solo aquí se confirma y se aplica: ninguna herramienta lo
 * hace. El contenido viene de Jira o de una herramienta y se muestra como texto.
 */
export function ChangePreviewDialog({ changeId, onClose, onChanged, onLoaded }: Props) {
  const preview = useAsync(
    async (signal) => {
      const loaded = await api.backlogPreview(changeId, signal);
      onLoaded?.(loaded);
      return loaded;
    },
    [changeId],
  );
  const [applying, setApplying] = useState(false);
  const [applied, setApplied] = useState<BacklogChange | null>(null);
  const [failure, setFailure] = useState<ApiRequestError | Error | null>(null);

  const data = preview.data;
  const pending = data?.status === 'pending';
  const canApply =
    data !== null &&
    pending &&
    data.writeEnabled &&
    !data.hasConflicts &&
    !preview.loading &&
    !applying &&
    !applied;

  async function apply() {
    if (!data) return;
    setApplying(true);
    setFailure(null);
    try {
      const result = await api.applyBacklogChange(data.id, data.previewHash);
      setApplied(result);
      onChanged?.(result);
    } catch (error) {
      setFailure(error instanceof Error ? error : new Error(String(error)));
      // Con la vista previa vieja cada clic repetiría el 409: se relee, y se confirma sobre lo nuevo.
      if (
        error instanceof ApiRequestError &&
        (error.code === 'PREVIEW_MISMATCH' || error.code === 'CONFLICT')
      ) {
        preview.reload();
      }
    } finally {
      setApplying(false);
    }
  }

  /** Solo local: el cambio queda descartado en el historial y no se toca Jira. */
  async function discard() {
    if (!data) return;
    setFailure(null);
    try {
      onChanged?.(await api.discardBacklogChange(data.id));
      onClose();
    } catch (error) {
      setFailure(error instanceof Error ? error : new Error(String(error)));
    }
  }

  return (
    <Modal open title="Revisar cambios en Jira" wide onClose={onClose}>
      <div className="space-y-4">
        {preview.loading && !data && <Spinner label="Leyendo los valores actuales de Jira…" />}
        {preview.error && (
          <ErrorBox title="No se pudo preparar la vista previa">
            {describeApiError(preview.error)}
          </ErrorBox>
        )}

        {data && (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <p className="min-w-0 flex-1 break-words font-bold">{data.title}</p>
              <Badge>{data.originTool}</Badge>
              <Badge variant={STATUS_LABEL[(applied ?? data).status].variant}>
                {STATUS_LABEL[(applied ?? data).status].text}
              </Badge>
            </div>

            {!data.writeEnabled && (
              <Notice variant="warning">
                La escritura en Jira está deshabilitada para este repositorio, así que no se puede
                aplicar nada.{' '}
                <Link to={`/repos/${data.repoId}/settings`} className={linkClass}>
                  Habilítala en la configuración
                </Link>
                .
              </Notice>
            )}
            {!pending && !applied && (
              <Notice variant="info">
                Este cambio está «{STATUS_LABEL[data.status].text.toLowerCase()}» y ya no se puede
                aplicar. Puedes verlo en el historial.
              </Notice>
            )}
            {pending && data.hasConflicts && !applied && (
              <Notice variant="error">
                Algo cambió en Jira después de proponer el cambio, así que no se puede aplicar tal
                cual. Si lo resolviste en Jira, cierra y vuelve a abrir la revisión para
                comprobarlo; si ya no te sirve, descártalo.
              </Notice>
            )}

            {applied ? (
              <>
                <Notice variant={applied.status === 'applied' ? 'success' : 'error'}>
                  {applied.status === 'applied'
                    ? 'Los cambios se aplicaron en Jira.'
                    : applied.results.some((result) => result.code === CREATED_NOT_MOVED)
                      ? 'La historia se creó en Jira, pero no se pudo mover al sprint: revísala allí.'
                      : applied.results.some((result) => result.status === 'unconfirmed')
                        ? 'No se pudo confirmar si una operación se aplicó: revisa el issue en Jira. Lo aplicado, y lo que sí se haya aplicado, se puede deshacer desde el historial.'
                        : applied.status === 'partially_applied'
                          ? 'Se aplicó solo una parte: la operación que falló detuvo el resto. Lo aplicado se puede deshacer desde el historial.'
                          : 'No se aplicó ningún cambio.'}
                </Notice>
                <ChangeResults change={applied} />
              </>
            ) : (
              <>
                {data.summary && <p className="whitespace-pre-wrap break-words">{data.summary}</p>}
                {data.ops.map((op) => (
                  <OpSection key={op.index} op={op} />
                ))}
              </>
            )}

            {failure && (
              <ErrorBox title="No se pudo aplicar">
                <p>{describeApiError(failure)}</p>
                {failure instanceof ApiRequestError && failure.conflicts && (
                  <ul className="mt-1 list-disc pl-5">
                    {failure.conflicts.map((conflict) => (
                      <li key={`${conflict.opIndex}-${conflict.key}`}>
                        {conflict.key}: {conflict.fields.join(', ')}
                      </li>
                    ))}
                  </ul>
                )}
              </ErrorBox>
            )}
          </>
        )}

        <div className="flex flex-nowrap items-center justify-end gap-2 whitespace-nowrap">
          {applied ? (
            <Button size="medium" onClick={onClose}>
              Cerrar
            </Button>
          ) : (
            <>
              {pending && (
                <Button
                  size="medium"
                  variant="ghost"
                  disabled={applying}
                  onClick={() => void discard()}
                >
                  Descartar cambio
                </Button>
              )}
              {data && (
                <Button size="medium" disabled={!canApply} onClick={() => void apply()}>
                  {applying ? 'Aplicando…' : 'Confirmar y aplicar en Jira'}
                </Button>
              )}
            </>
          )}
        </div>
      </div>
    </Modal>
  );
}
