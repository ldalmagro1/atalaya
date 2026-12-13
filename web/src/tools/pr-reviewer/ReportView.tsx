import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Severity,
  type Finding,
  type FindingStatus,
  type ReviewDetail,
  type UpdateFindingBody,
} from '@atalaya/contracts';
import { Badge } from '../../components/Badge';
import { Button } from '../../components/Button';
import { Card } from '../../components/Card';
import { MarkdownView } from '../../components/MarkdownView';
import { Notice } from '../../components/Notice';
import { Spinner } from '../../components/Spinner';
import { reviewerApi } from './api';
import { BulkActions } from './BulkActions';
import { describeError } from './errors';
import { FindingCard } from './FindingCard';
import { formatDate, safeUrl } from './format';
import { RISK, SEVERITY, STATUS } from './labels';
import { PublishModal } from './PublishModal';
import { Section } from './Section';
import { GitHubLink, linkClass } from './shared';

/** El informe de una revisión. Solo cambia el borrador local; publicar pide confirmación. */
export function ReportView({
  initial,
  repoId,
}: {
  initial: ReviewDetail;
  /** `null` si el repositorio ya no está en Atalaya. */
  repoId: number | null;
}) {
  const [review, setReview] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [downgraded, setDowngraded] = useState(false);

  const draft = review.status === 'draft';
  const accepted = review.findings.filter((finding) => finding.status === 'accepted').length;
  // Sin hallazgos se puede publicar el resumen; con hallazgos hace falta aceptar alguno.
  const nothingToPublish = accepted === 0 && review.findings.length > 0;

  /** Un cambio sobre el borrador; devuelve si se guardó. */
  const run = async (change: () => Promise<void>): Promise<boolean> => {
    setBusy(true);
    setError(null);
    try {
      await change();
      return true;
    } catch (reason) {
      setError(describeError(reason));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const fixes = review.findings.filter((finding) => finding.suggestedChange).length;

  const update = (finding: Finding, changes: UpdateFindingBody) =>
    run(async () => {
      const saved = await reviewerApi.updateFinding(review.id, finding.id, changes);
      setReview((current) => ({
        ...current,
        findings: current.findings.map((item) => (item.id === saved.id ? saved : item)),
      }));
    });

  const bulk = (findings: Finding[], status: FindingStatus) =>
    run(async () => {
      setReview(
        await reviewerApi.bulkFindings(review.id, { ids: findings.map((item) => item.id), status }),
      );
    });

  const setDiscarded = (discarded: boolean) =>
    run(async () => {
      const change = discarded ? reviewerApi.discardReview : reviewerApi.restoreReview;
      setReview(await change(review.id));
    });

  const published = async (result: { downgradedToGeneral: boolean; htmlUrl: string }) => {
    setPublishing(false);
    setDowngraded(result.downgradedToGeneral);
    setReview((current) => ({ ...current, status: 'published', publishedUrl: result.htmlUrl }));
    await run(async () => setReview(await reviewerApi.review(review.id)));
  };

  return (
    <div className="space-y-6">
      <header className="space-y-2">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <h2 className="min-w-0 flex-1 break-words">
            <a
              href={safeUrl(review.prUrl)}
              target="_blank"
              rel="noopener noreferrer"
              className={linkClass}
            >
              #{review.prNumber} {review.prTitle}
            </a>
          </h2>
          {review.status !== 'published' && (
            <Button variant="secondary" disabled={busy} onClick={() => void setDiscarded(draft)}>
              {draft ? 'Descartar revisión' : 'Restaurar revisión'}
            </Button>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-text-600">
          <Badge variant={STATUS[review.status].variant}>{STATUS[review.status].text}</Badge>
          {repoId === null ? (
            <span>
              {review.repoOwner}/{review.repoName}
            </span>
          ) : (
            <Link to={`/repos/${repoId}`} className={linkClass}>
              {review.repoOwner}/{review.repoName}
            </Link>
          )}
          <span>
            Commit <em className="italic">{review.headSha.slice(0, 7)}</em>
          </span>
          <span>Modelo: {review.reportedModel ?? 'no informado'}</span>
          <span>{formatDate(review.createdAt)}</span>
        </div>
      </header>

      {review.status === 'published' && (
        <Notice
          variant="success"
          action={
            review.publishedUrl && (
              <GitHubLink url={review.publishedUrl}>Ver el review en GitHub</GitHubLink>
            )
          }
        >
          <span className="font-bold">Publicada en GitHub.</span>
          {downgraded &&
            ' GitHub rechazó los comentarios en línea: todo se publicó en el cuerpo del review.'}
        </Notice>
      )}

      {review.status === 'discarded' && (
        <Notice variant="info">
          <span className="font-bold">Revisión descartada.</span> Sigue en el historial, pero no se
          publica ni se tiene en cuenta en las revisiones siguientes.
        </Notice>
      )}

      <Card className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-xl">Resumen</h3>
          <Badge variant={RISK[review.risk].variant}>{RISK[review.risk].text}</Badge>
        </div>
        <MarkdownView imagesAsLinks italicCode>
          {review.summary}
        </MarkdownView>
        {review.focusNote && (
          <p className="break-words text-text-600">Foco pedido: {review.focusNote}</p>
        )}
      </Card>

      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3 border-x border-transparent px-3">
          <div className="flex flex-wrap items-center gap-2">
            <h3>Hallazgos ({review.findings.length})</h3>
            {fixes > 0 && <Badge variant="success">Arreglos sugeridos</Badge>}
          </div>
          {draft && review.findings.length > 0 && (
            <div className="flex flex-wrap gap-2">
              <BulkActions
                accept="Aceptar todo"
                disabled={busy}
                onChange={(status) => void bulk(review.findings, status)}
              />
            </div>
          )}
        </div>
        {review.findings.length === 0 && (
          <p className="text-text-600">La revisión no encontró problemas.</p>
        )}
        {Severity.options.map((severity) => {
          const group = review.findings.filter((finding) => finding.severity === severity);
          if (group.length === 0) return null;
          const { heading } = SEVERITY[severity];
          return (
            <Section
              key={severity}
              title={`${heading} (${group.length})`}
              actions={
                draft && (
                  <BulkActions
                    section={heading}
                    accept="Aceptar"
                    discard="Descartar"
                    disabled={busy}
                    onChange={(status) => void bulk(group, status)}
                  />
                )
              }
            >
              {group.map((finding) => (
                <FindingCard
                  key={finding.id}
                  finding={finding}
                  editable={draft}
                  busy={busy}
                  onChange={(changes) => update(finding, changes)}
                />
              ))}
            </Section>
          );
        })}
      </div>

      {error && (
        <Notice variant="error">
          <span className="font-bold">No se pudo completar.</span> {error}
        </Notice>
      )}
      {busy && <Spinner label="Guardando…" />}

      {draft && (
        <div className="flex flex-wrap items-center gap-3">
          <Button disabled={busy || nothingToPublish} onClick={() => setPublishing(true)}>
            Vista previa de publicación
            {accepted > 0 && ` - (${accepted} ${accepted === 1 ? 'hallazgo' : 'hallazgos'})`}
          </Button>
          {nothingToPublish && (
            <span className="text-text-600">Acepta al menos un hallazgo para publicar.</span>
          )}
        </div>
      )}

      {publishing && (
        <PublishModal
          reviewId={review.id}
          onClose={() => setPublishing(false)}
          onPublished={(result) => void published(result)}
        />
      )}
    </div>
  );
}
