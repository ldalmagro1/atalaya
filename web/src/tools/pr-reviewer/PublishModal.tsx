import { useRef, useState } from 'react';
import type { Finding, PublishPreviewResponse, PublishResponse } from '@atalaya/contracts';
import { Button } from '../../components/Button';
import { MarkdownView } from '../../components/MarkdownView';
import { Modal } from '../../components/Modal';
import { Notice } from '../../components/Notice';
import { Spinner } from '../../components/Spinner';
import { useAsync } from '../../hooks/useAsync';
import { reviewerApi } from './api';
import { describePublishError, isCode } from './errors';
import { LoadError } from './shared';
import { ChangeDiff } from './SuggestedChange';

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

/** Vista previa y confirmación: la única forma de publicar en GitHub. */
export function PublishModal({
  reviewId,
  findings,
  onClose,
  onPublished,
}: {
  reviewId: number;
  /** Para mostrar cada arreglo sobre las líneas que reemplaza. */
  findings: Finding[];
  onClose: () => void;
  onPublished: (result: PublishResponse) => void;
}) {
  const preview = useAsync((signal) => reviewerApi.publishPreview(reviewId, signal), [reviewId]);
  const [publishing, setPublishing] = useState(false);
  const [failure, setFailure] = useState<unknown>(null);
  // El estado tarda un render: la referencia evita publicar dos veces con un doble click.
  const sending = useRef(false);

  const publish = async (previewHash: string) => {
    if (sending.current) return;
    sending.current = true;
    setPublishing(true);
    setFailure(null);
    try {
      onPublished(await reviewerApi.publish(reviewId, previewHash));
    } catch (reason) {
      setFailure(reason);
    } finally {
      sending.current = false;
      setPublishing(false);
    }
  };

  const close = () => {
    if (!sending.current) onClose();
  };
  const stale = isCode(failure, 'PREVIEW_MISMATCH');
  const blocked = stale || isCode(failure, 'PR_UPDATED');

  return (
    <Modal open wide title="Vista previa de publicación" onClose={close}>
      <div className="space-y-4">
        {preview.error ? (
          <LoadError
            title="No se pudo generar la vista previa."
            error={preview.error}
            onRetry={preview.reload}
          />
        ) : !preview.data || preview.loading ? (
          <Spinner label="Generando la vista previa…" />
        ) : (
          <Preview plan={preview.data} findings={findings} />
        )}
        {failure !== null && (
          <Notice
            variant="error"
            action={
              stale && (
                <Button
                  variant="secondary"
                  onClick={() => {
                    setFailure(null);
                    preview.reload();
                  }}
                >
                  Actualizar vista previa
                </Button>
              )
            }
          >
            <span className="font-bold">No se publicó.</span> {describePublishError(failure)}
          </Notice>
        )}
        <div className="flex flex-wrap items-center justify-end gap-2">
          {publishing && <Spinner label="Publicando…" />}
          <Button variant="secondary" disabled={publishing} onClick={close}>
            Cancelar
          </Button>
          <Button
            disabled={publishing || blocked || !preview.data || preview.loading}
            onClick={() => preview.data && void publish(preview.data.previewHash)}
          >
            Confirmar y publicar en GitHub
          </Button>
        </div>
      </div>
    </Modal>
  );
}

/** El bloque aplicable va al final del comentario; la cerca no se repite dentro de él. */
const SUGGESTION_BLOCK = /\n\n(`{3,})suggestion\n[\s\S]*?\1$/;

/** Los comentarios en línea salen, en orden, de los aceptados que no van al cuerpo. */
function changesByComment(plan: PublishPreviewResponse, findings: Finding[]) {
  const general = new Set(plan.general.map((finding) => finding.id));
  const inline = findings.filter(
    (finding) => finding.status === 'accepted' && !general.has(finding.id),
  );
  return plan.inline.map((comment, index) => {
    const finding = inline[index];
    return finding?.file === comment.path && SUGGESTION_BLOCK.test(comment.body)
      ? finding.suggestedChange
      : undefined;
  });
}

function Preview({ plan, findings }: { plan: PublishPreviewResponse; findings: Finding[] }) {
  const { inline, general, invalidLines } = plan.counts;
  const changes = changesByComment(plan, findings);
  return (
    <div className="space-y-3">
      <p>
        {plural(inline, 'comentario en línea', 'comentarios en línea')} ·{' '}
        {plural(general, 'general', 'generales')}
      </p>
      {invalidLines > 0 && (
        <Notice variant="warning">
          {plural(invalidLines, 'hallazgo señala', 'hallazgos señalan')} líneas que no están en el
          diff: va en el cuerpo del review y no en línea.
        </Notice>
      )}
      <div className="rounded-xl border border-background-300 bg-background-50 p-3">
        <MarkdownView imagesAsLinks italicCode>
          {plan.body}
        </MarkdownView>
      </div>
      {plan.inline.length > 0 && (
        <details open={changes.some(Boolean)}>
          <summary className="cursor-pointer rounded-xl font-bold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500">
            Ver los comentarios en línea
          </summary>
          <ul className="mt-2 space-y-2">
            {plan.inline.map((comment, index) => {
              const change = changes[index];
              return (
                <li
                  key={index}
                  className="space-y-2 rounded-xl border border-background-300 bg-background-50 p-3"
                >
                  <p className="break-all font-mono text-text-600">
                    {comment.path}:
                    {comment.start_line ? `${comment.start_line}-${comment.line}` : comment.line}
                  </p>
                  <MarkdownView imagesAsLinks italicCode>
                    {change ? comment.body.replace(SUGGESTION_BLOCK, '') : comment.body}
                  </MarkdownView>
                  {change && (
                    <div className="space-y-2 rounded-xl border-2 border-accent-500 bg-accent-500/10 p-3">
                      <p className="font-bold">
                        {change.replacement === ''
                          ? 'Arreglo propuesto: elimina estas líneas'
                          : 'Arreglo propuesto'}
                      </p>
                      <ChangeDiff change={change} />
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </details>
      )}
    </div>
  );
}
