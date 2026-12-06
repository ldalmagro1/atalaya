import { useState } from 'react';
import { Link } from 'react-router-dom';
import type { PullDetailResponse, PullFileEntry, PullSummary, Repo } from '@atalaya/contracts';
import { Badge } from '../../components/Badge';
import { Checkbox } from '../../components/Checkbox';
import { Modal } from '../../components/Modal';
import { Notice } from '../../components/Notice';
import { Spinner } from '../../components/Spinner';
import { fieldClass } from '../../components/fieldClass';
import { useAsync } from '../../hooks/useAsync';
import { reviewerApi } from './api';
import { CopyText } from './CopyText';
import { formatNumber } from './format';
import { focusChars, requestTexts } from './requestText';
import { LoadError, linkClass } from './shared';
import { useInputSize } from './useInputSize';

const MAX_FOCUS_CHARS = 500;

const byDefault = (file: PullFileEntry) => !file.ignored;

/** El modal de pedido de revisión: arma el texto para Claude. No inicia nada. */
export function RequestModal({
  repo,
  pull,
  onClose,
}: {
  repo: Repo;
  pull: PullSummary;
  onClose: () => void;
}) {
  const detail = useAsync((signal) => reviewerApi.pull(repo, pull.number, signal), [pull.number]);
  return (
    <Modal
      open
      wide
      hideScrollbar
      title={`Pedir revisión del PR #${pull.number}`}
      onClose={onClose}
    >
      <div className="space-y-4">
        <p className="break-words text-text-600">{pull.title}</p>
        {detail.error ? (
          <LoadError
            title="No se pudo cargar el pull request."
            error={detail.error}
            onRetry={detail.reload}
          />
        ) : !detail.data ? (
          <Spinner label="Cargando los archivos…" />
        ) : (
          <RequestForm repo={repo} pull={detail.data} />
        )}
      </div>
    </Modal>
  );
}

function RequestForm({ repo, pull }: { repo: Repo; pull: PullDetailResponse }) {
  const [checked, setChecked] = useState(
    () => new Set(pull.files.filter(byDefault).map((file) => file.filename)),
  );
  const [focusNote, setFocusNote] = useState('');

  const selected = pull.files.map((file) => file.filename).filter((name) => checked.has(name));
  const isDefault = pull.files.every((file) => checked.has(file.filename) === byDefault(file));
  const { size, error, retry } = useInputSize(repo, pull.number, selected);

  const measured = size !== null && selected.every((name) => size.files.has(name));
  const chars = measured
    ? selected.reduce((total, name) => total + (size.files.get(name) ?? 0), size.baseChars) +
      focusChars(focusNote)
    : null;
  const overThreshold = chars !== null && size !== null && chars > size.warnChars;
  const outdated = size !== null && size.headSha !== pull.headSha;
  const blocked = selected.length === 0 || chars === null;

  const texts = requestTexts({
    repo: `${repo.owner}/${repo.name}`,
    prNumber: pull.number,
    files: isDefault ? null : selected,
    focusNote,
  });

  const toggle = (name: string) =>
    setChecked((current) => {
      const next = new Set(current);
      if (!next.delete(name)) next.add(name);
      return next;
    });

  const count = `${selected.length} ${selected.length === 1 ? 'archivo' : 'archivos'}`;

  return (
    <div className="space-y-4">
      <fieldset className="space-y-2">
        <legend className="font-bold">Archivos a revisar</legend>
        <ul className="scrollbar-none max-h-64 space-y-1 overflow-y-auto rounded-xl border border-background-300 bg-background-50 p-2">
          {pull.files.map((file) => (
            <li key={file.filename}>
              <label className="flex items-center gap-2">
                <Checkbox
                  checked={checked.has(file.filename)}
                  onChange={() => toggle(file.filename)}
                />
                <span className="min-w-0 flex-1 break-all font-mono">{file.filename}</span>
                {file.ignored && <Badge>ignorado</Badge>}
                <span className="shrink-0 font-mono text-sm text-text-600">
                  +{file.additions}/-{file.deletions}
                </span>
              </label>
            </li>
          ))}
        </ul>
      </fieldset>

      {error ? (
        <LoadError title="No se pudo medir el pedido." error={error} onRetry={retry} />
      ) : (
        <p role="status" className={overThreshold ? 'font-bold' : 'text-text-600'}>
          {chars === null || size === null
            ? `${count} · calculando el tamaño…`
            : `${count} · ~${formatNumber(chars)} caracteres de entrada (umbral de aviso ${formatNumber(size.warnChars)})`}
        </p>
      )}
      {overThreshold && chars !== null && size !== null && (
        <Notice variant="warning">
          El pedido mide ~{formatNumber(chars)} caracteres y supera el umbral de{' '}
          {formatNumber(size.warnChars)}. Puedes copiarlo igual, pero la revisión consumirá mucho
          más de tu sesión de Claude y puede ser menos precisa. Para achicarlo, destilda archivos.
        </Notice>
      )}
      {outdated && (
        <Notice variant="warning">
          El PR cambió mientras se medía. Cierra esta ventana y vuelve a abrirla.
        </Notice>
      )}
      {selected.length === 0 && <p className="font-bold">Marca al menos un archivo.</p>}

      <label className="block space-y-1">
        <span className="font-bold">¿En qué quieres que se enfoque la revisión? (opcional)</span>
        <textarea
          value={focusNote}
          maxLength={MAX_FOCUS_CHARS}
          rows={2}
          onChange={(event) => setFocusNote(event.target.value)}
          className={`${fieldClass} block w-full resize-y`}
        />
      </label>

      <section className="space-y-3">
        <h3 className="text-base">Pega esto en Claude Code</h3>
        {texts.command ? (
          <CopyText label="Comando" text={texts.command} disabled={blocked} />
        ) : (
          <p className="text-text-600">{texts.noCommandReason} Usa la instrucción.</p>
        )}
        <CopyText
          label={texts.command ? 'O, en lenguaje natural' : 'Instrucción'}
          text={texts.sentence}
          disabled={blocked}
        />
        <p className="text-text-600">
          ¿Todavía no registraste el servidor?{' '}
          <Link to="/claude" className={linkClass}>
            Conectar con Claude
          </Link>
          .
        </p>
        <Notice variant="info">
          Esta revisión la hace Claude en tu sesión y consume tu plan. Atalaya solo guarda el
          borrador.
        </Notice>
      </section>
    </div>
  );
}
