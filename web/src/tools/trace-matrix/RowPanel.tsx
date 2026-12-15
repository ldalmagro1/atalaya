import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { TaskSprint, TraceFinding, TraceRef, TraceRow } from '@atalaya/contracts';
import { buttonClass } from '../../components/buttonClass';
import { PILL, StatusPill } from './status';
import { formatScanTime } from './format';
import {
  TYPE_LABEL,
  branchesOf,
  commitsOf,
  pullsOf,
  rowLabel,
  rowTitle,
  similarOf,
  sprintsOf,
  testsOf,
} from './view';

const link =
  'text-accent-600 hover:text-accent-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500';

function Step({
  title,
  gap = false,
  children,
}: {
  title: string;
  /** El eslabón vacío: borde punteado. */
  gap?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div
      data-gap={gap ? 'true' : undefined}
      className={`relative flex flex-col gap-1 rounded-xl bg-background-50 px-3 py-2 ${
        gap ? 'border-2 border-dashed border-text-600' : 'border border-background-300'
      }`}
    >
      <span className="text-sm font-bold text-text-600">{title}</span>
      {children}
    </div>
  );
}

const Joint = () => <div aria-hidden="true" className="ml-6 h-3 w-0.5 bg-background-300" />;

const BAR_FALLBACK = 56;

/** Dónde termina la barra superior: el panel nace justo debajo, también con la página desplazada. */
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

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-sm text-text-600">{label}</dt>
      <dd className="m-0 break-words">{children}</dd>
    </div>
  );
}

function pullDetail(pull: TraceRef) {
  return pull.pullState === 'merged' ? 'Fusionado' : 'Abierto';
}

/** El panel lateral de 30rem con los datos de una fila y el recorrido de la User Story. */
export function RowPanel({
  row,
  findings,
  sprints,
  baseBranch,
  scannedAt,
  onClose,
}: {
  row: TraceRow;
  findings: readonly TraceFinding[];
  sprints: readonly TaskSprint[];
  baseBranch: string | null;
  scannedAt: string;
  onClose: () => void;
}) {
  const top = useBarBottom();
  const closeRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  useEffect(() => {
    const modalOpen = () => document.querySelector('[aria-modal="true"]') !== null;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || modalOpen()) return;
      if (event.target instanceof Element && event.target.closest('input, textarea, select'))
        return;
      onCloseRef.current();
    };
    // Un click fuera del panel lo cierra; sobre otra fila se abre esa.
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target;
      if (!(target instanceof Element) || modalOpen()) return;
      if (panelRef.current?.contains(target) || target.closest('[data-row-id], [data-keep-detail]'))
        return;
      onCloseRef.current();
    };
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('mousedown', onPointerDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('mousedown', onPointerDown);
    };
  }, []);

  // Al abrir (y al pasar a otra fila) el foco entra al panel.
  useEffect(() => {
    closeRef.current?.focus();
  }, [row.id]);

  const { issue } = row;
  const label = rowLabel(row);
  const branches = branchesOf(row);
  const commits = commitsOf(row);
  const pulls = pullsOf(row);
  const proofs = testsOf(row);
  const similar = similarOf(row, findings);
  const names = sprintsOf(row, sprints);
  const base = baseBranch ?? 'la rama base';

  return (
    <aside
      ref={panelRef}
      role="dialog"
      aria-label={`Detalle de ${label}`}
      // Sin margen: el contenedor de la página separa a sus hijos con `space-y`.
      style={{ top, marginTop: 0 }}
      // Enfocable: tras un click en su contenido, las flechas lo desplazan.
      tabIndex={-1}
      className="scrollbar-none focus:outline-none fixed bottom-0 right-0 z-40 flex w-full max-w-[30rem] flex-col gap-6 overflow-y-auto border-l border-background-200 bg-background-100 p-6 shadow-sm"
    >
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-bold">{label}</span>
            {issue && (
              <span className={`${PILL} border-background-300 bg-background-200 text-text-800`}>
                {TYPE_LABEL[issue.type]}
              </span>
            )}
            <StatusPill status={row.status} />
          </div>
          <h2 className="break-words font-heading text-2xl font-bold">
            {rowTitle(row, baseBranch)}
          </h2>
        </div>
        <button
          ref={closeRef}
          type="button"
          aria-label="Cerrar"
          title="Cerrar"
          onClick={onClose}
          className={buttonClass('ghost')}
        >
          <span aria-hidden="true">✕</span>
        </button>
      </div>

      {issue && (
        <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
          <Field label="Épica">
            {issue.epic ? (
              <>
                <span className="font-bold">{issue.epic.key}</span>
                {issue.epic.summary !== issue.epic.key && ` ${issue.epic.summary}`}
              </>
            ) : (
              'Sin épica'
            )}
          </Field>
          <Field label="Estado en Jira">{issue.status.name}</Field>
          <Field label="Sprint">{names.length > 0 ? names.join(', ') : 'Sin sprint'}</Field>
          <Field label="Puntos">{issue.points ?? 'Sin estimar'}</Field>
          <Field label="Responsable">{issue.assignee ?? 'Sin responsable'}</Field>
        </dl>
      )}

      <section className="flex flex-col gap-2">
        <h3 className="font-heading text-xl font-bold">Recorrido</h3>
        <p className="text-sm text-text-600">
          {issue ? 'De la User Story a sus pruebas' : 'Del código a sus pruebas'}, según el escaneo
          de {formatScanTime(scannedAt)}.
        </p>
        <div className="flex flex-col">
          {issue && (
            <>
              <Step title="User Story">
                <span>
                  <a
                    href={issue.url}
                    target="_blank"
                    rel="noreferrer"
                    className={`font-bold ${link}`}
                  >
                    {issue.key}
                  </a>{' '}
                  en Jira
                </span>
              </Step>
              <Joint />
              <Step title={`Ramas · ${branches.length}`} gap={branches.length === 0}>
                {branches.length === 0 ? (
                  <span className="font-bold">Ninguna rama vinculada</span>
                ) : (
                  branches.map((branch) => (
                    <a
                      key={branch.id}
                      href={branch.url}
                      target="_blank"
                      rel="noreferrer"
                      className={`font-mono text-sm ${link}`}
                    >
                      {branch.id}
                    </a>
                  ))
                )}
              </Step>
              <Joint />
            </>
          )}
          <Step title={`Commits en ${base} · ${commits.length}`} gap={commits.length === 0}>
            {commits.length === 0 ? (
              <span className="font-bold">Ningún commit vinculado</span>
            ) : (
              <ul className="list-none p-0">
                {commits.map((commit) => (
                  <li key={commit.id} className="text-sm">
                    <a
                      href={commit.url}
                      target="_blank"
                      rel="noreferrer"
                      className={`font-mono ${link}`}
                    >
                      {commit.id.slice(0, 7)}
                    </a>{' '}
                    {commit.label}
                  </li>
                ))}
              </ul>
            )}
          </Step>
          <Joint />
          <Step title={`Pull requests · ${pulls.length}`} gap={pulls.length === 0}>
            {pulls.length === 0 ? (
              <span className="font-bold">Ningún pull request vinculado</span>
            ) : (
              <ul className="flex list-none flex-col gap-1 p-0">
                {pulls.map((pull) => (
                  <li key={pull.id}>
                    <a
                      href={pull.url}
                      target="_blank"
                      rel="noreferrer"
                      className={`font-github font-bold ${link}`}
                    >
                      PR #{pull.id}
                    </a>{' '}
                    <span className="font-github">{pull.label}</span>
                    <span className="block text-sm text-text-600">
                      {pullDetail(pull)}
                      {pull.pullState === 'merged' ? ` en ${base}` : ''}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Step>
          <Joint />
          <Step title={`Pruebas · ${proofs.length}`} gap={proofs.length === 0}>
            {proofs.length === 0 ? (
              <>
                <span className="font-bold">Ninguna prueba vinculada</span>
                {similar.map((finding, index) => (
                  <span key={`${finding.foundKey}-${index}`} className="text-sm">
                    Una prueba menciona{' '}
                    <span className="font-mono font-bold">{finding.foundKey}</span>, que no cumple
                    el formato de ID:{' '}
                    <span className="font-mono">
                      {finding.ref?.locations[0] ?? finding.ref?.label}
                    </span>
                  </span>
                ))}
              </>
            ) : (
              <ul className="list-none p-0">
                {proofs.map((proof) => (
                  <li key={proof.url}>
                    <a
                      href={proof.url}
                      target="_blank"
                      rel="noreferrer"
                      className={`font-mono text-sm ${link}`}
                    >
                      {proof.label}
                    </a>
                    <span className="block text-sm text-text-600">
                      {proof.locations.length > 0
                        ? proof.locations.join(', ')
                        : 'Sin línea indicada'}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Step>
        </div>
      </section>
    </aside>
  );
}
