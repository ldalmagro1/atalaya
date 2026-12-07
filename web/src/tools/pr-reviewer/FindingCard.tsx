import { useState, type FormEvent } from 'react';
import type { Finding, FindingStatus, UpdateFindingBody } from '@atalaya/contracts';
import { Badge } from '../../components/Badge';
import { Button } from '../../components/Button';
import { MarkdownView } from '../../components/MarkdownView';
import { fieldClass } from '../../components/fieldClass';
import { location } from './format';
import { CATEGORY, CONFIDENCE, SEVERITY } from './labels';
import { SuggestedChange } from './SuggestedChange';

interface FindingCardProps {
  finding: Finding;
  /** Solo los hallazgos de un borrador se cambian. */
  editable: boolean;
  busy: boolean;
  onChange: (changes: UpdateFindingBody) => Promise<boolean>;
}

export function FindingCard({ finding, editable, busy, onChange }: FindingCardProps) {
  const [editing, setEditing] = useState(false);
  const suspicion = finding.confidence === 'low';
  const where = location(finding);
  const titleId = `hallazgo-${finding.id}`;

  /** Volver a pulsar el estado elegido lo deja pendiente. */
  const toggle = (status: FindingStatus) =>
    void onChange({ status: finding.status === status ? 'pending' : status });

  return (
    <article
      aria-labelledby={titleId}
      className={`space-y-3 rounded-xl border bg-background-100 p-4 shadow-sm ${
        suspicion ? 'border-dashed border-text-600' : 'border-background-200'
      } ${finding.status === 'accepted' ? 'ring-2 ring-accent-500' : ''}`}
    >
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant={SEVERITY[finding.severity].variant}>
          {SEVERITY[finding.severity].text}
        </Badge>
        <Badge>{CATEGORY[finding.category]}</Badge>
        <Badge variant={CONFIDENCE[finding.confidence].variant}>
          {CONFIDENCE[finding.confidence].text}
        </Badge>
        {finding.suggestedChange && <Badge variant="success">Trae un arreglo</Badge>}
        {finding.outsideChanges && <Badge variant="major">Posible inconveniente</Badge>}
        {suspicion && <span className="font-bold">Sospecha: verificar</span>}
        {finding.status !== 'pending' && (
          <span className="ml-auto text-text-600">
            {finding.status === 'accepted' ? 'Aceptado' : 'Descartado'}
          </span>
        )}
      </div>

      {editing ? (
        <EditForm
          finding={finding}
          busy={busy}
          onCancel={() => setEditing(false)}
          onSave={async (changes) => {
            if (await onChange(changes)) setEditing(false);
          }}
        />
      ) : (
        <>
          <h5 id={titleId} className="break-words text-xl">
            {finding.title}
          </h5>
          {where && <p className="break-all font-mono text-text-600">{where}</p>}
          <MarkdownView imagesAsLinks italicCode>
            {finding.explanation}
          </MarkdownView>
          {finding.suggestion && (
            <div className="space-y-1">
              <p className="font-bold">Sugerencia</p>
              <MarkdownView imagesAsLinks italicCode>
                {finding.suggestion}
              </MarkdownView>
            </div>
          )}
          {finding.suggestedChange && (
            <SuggestedChange
              change={finding.suggestedChange}
              publish={finding.publishSuggestion !== false}
              disabled={!editable || busy}
              onToggle={(publishSuggestion) => void onChange({ publishSuggestion })}
            />
          )}
          {finding.evidence && (
            <details>
              <summary className="cursor-pointer rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500">
                Evidencia
              </summary>
              <div className="mt-2">
                <MarkdownView imagesAsLinks italicCode>
                  {finding.evidence}
                </MarkdownView>
              </div>
            </details>
          )}
        </>
      )}

      {editable && !editing && (
        <div className="flex flex-wrap gap-2">
          <Button
            variant={finding.status === 'accepted' ? 'primary' : 'secondary'}
            aria-pressed={finding.status === 'accepted'}
            disabled={busy}
            onClick={() => toggle('accepted')}
          >
            Aceptar
          </Button>
          <Button
            variant={finding.status === 'discarded' ? 'danger' : 'secondary'}
            aria-pressed={finding.status === 'discarded'}
            disabled={busy}
            onClick={() => toggle('discarded')}
          >
            Descartar
          </Button>
          <Button variant="ghost" disabled={busy} onClick={() => setEditing(true)}>
            Editar
          </Button>
        </div>
      )}
    </article>
  );
}

function EditForm({
  finding,
  busy,
  onCancel,
  onSave,
}: {
  finding: Finding;
  busy: boolean;
  onCancel: () => void;
  onSave: (changes: UpdateFindingBody) => Promise<void>;
}) {
  const [title, setTitle] = useState(finding.title);
  const [explanation, setExplanation] = useState(finding.explanation);
  const [suggestion, setSuggestion] = useState(finding.suggestion ?? '');
  const valid = title.trim().length >= 3 && explanation.trim().length >= 10;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!valid) return;
    void onSave({
      title: title.trim(),
      explanation: explanation.trim(),
      suggestion: suggestion.trim() || null,
    });
  };

  const field = `${fieldClass} block w-full`;
  return (
    <form onSubmit={submit} className="space-y-3">
      <label className="block space-y-1">
        <span id={`hallazgo-${finding.id}`} className="font-bold">
          Título
        </span>
        <input
          value={title}
          maxLength={140}
          onChange={(event) => setTitle(event.target.value)}
          className={field}
        />
      </label>
      <label className="block space-y-1">
        <span className="font-bold">Explicación</span>
        <textarea
          value={explanation}
          rows={5}
          onChange={(event) => setExplanation(event.target.value)}
          className={`${field} resize-y`}
        />
      </label>
      <label className="block space-y-1">
        <span className="font-bold">Sugerencia (opcional)</span>
        <textarea
          value={suggestion}
          rows={3}
          onChange={(event) => setSuggestion(event.target.value)}
          className={`${field} resize-y`}
        />
      </label>
      {!valid && (
        <p className="font-bold">
          El título necesita al menos 3 caracteres y la explicación, al menos 10.
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={busy || !valid}>
          Guardar
        </Button>
        <Button variant="secondary" onClick={onCancel}>
          Cancelar
        </Button>
      </div>
    </form>
  );
}
