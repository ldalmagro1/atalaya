import type { TraceFinding, TraceRow } from '@atalaya/contracts';
import { Button } from '../../components/Button';
import { Card } from '../../components/Card';
import { rowLabel, rowTitle } from './view';

const linkClass =
  'text-accent-600 hover:text-accent-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500';
/** Cuántos hallazgos se muestran de cada grupo; el resto se ve filtrando la tabla. */
const SHOWN = 3;

function Group({
  title,
  count,
  children,
}: {
  title: string;
  count: number;
  children: React.ReactNode;
}) {
  if (count === 0) return null;
  return (
    <div>
      <div className="text-sm font-bold text-text-600">
        {title} · {count}
      </div>
      {children}
    </div>
  );
}

export interface FindingsProps {
  rows: readonly TraceRow[];
  findings: readonly TraceFinding[];
  baseBranch: string | null;
  /** Lleva a la fila: limpia los filtros, pasa a su página y abre su detalle. */
  onGoToRow: (rowId: string) => void;
  /** «Ver arriba»: muestra todos los huecos en la tabla. */
  onShowGaps: () => void;
}

/** «Huecos» y «Referencias para revisar»: los hallazgos agrupados por tipo. */
export function Findings({ rows, findings, baseBranch, onGoToRow, onShowGaps }: FindingsProps) {
  const byId = new Map(rows.map((row) => [row.id, row]));
  const ofType = (type: TraceFinding['type']) => findings.filter((item) => item.type === type);
  const notImplemented = ofType('done_not_implemented');
  const untested = ofType('implemented_untested');
  const orphans = ofType('code_without_issue');
  const unknown = ofType('test_unknown_issue');
  const typos = ofType('similar_key');

  const rowItem = (finding: TraceFinding) => {
    const row = finding.rowId ? byId.get(finding.rowId) : undefined;
    if (!row) return null;
    return (
      <li key={`${finding.type}-${row.id}`}>
        <button
          type="button"
          onClick={() => onGoToRow(row.id)}
          className={`font-bold ${linkClass}`}
        >
          {rowLabel(row)}
        </button>{' '}
        {row.issue && rowTitle(row, baseBranch)}
      </li>
    );
  };

  const hasGaps = notImplemented.length + untested.length > 0;
  const hasRefs = orphans.length + unknown.length + typos.length > 0;
  return (
    <section className="grid grid-cols-[repeat(auto-fit,minmax(17.5rem,1fr))] items-stretch gap-6">
      <Card aria-label="Huecos" className="flex flex-col gap-3">
        <h2 className="font-heading text-xl font-bold">Huecos</h2>
        {!hasGaps && (
          <p className="text-text-600">
            No hay huecos: todo lo terminado está implementado y probado.
          </p>
        )}
        <Group title="Terminados en Jira sin implementación" count={notImplemented.length}>
          <ul className="list-none p-0">{notImplemented.slice(0, SHOWN).map(rowItem)}</ul>
        </Group>
        <Group title="Implementados sin pruebas" count={untested.length}>
          <ul className="list-none p-0">{untested.slice(0, SHOWN).map(rowItem)}</ul>
        </Group>
        {hasGaps && (
          <Button className="mt-auto w-full py-3" onClick={onShowGaps}>
            Ver arriba
          </Button>
        )}
      </Card>
      <Card aria-label="Referencias para revisar" className="flex flex-col gap-3">
        <h2 className="font-heading text-xl font-bold">Referencias para revisar</h2>
        {!hasRefs && <p className="text-text-600">No hay referencias para revisar.</p>}
        <Group title="Pull requests o commits sin User Story" count={orphans.length}>
          <ul className="list-none p-0">
            {orphans.map((finding) => {
              const row = finding.rowId ? byId.get(finding.rowId) : undefined;
              if (!row) return null;
              return (
                <li key={row.id}>
                  <button
                    type="button"
                    onClick={() => onGoToRow(row.id)}
                    className={`text-left ${linkClass} ${row.id === 'commits' ? '' : 'font-github'}`}
                  >
                    {row.id === 'commits' ? rowTitle(row, baseBranch) : rowLabel(row)}
                  </button>
                  {row.id !== 'commits' && <> {rowTitle(row, baseBranch)}</>}
                </li>
              );
            })}
          </ul>
        </Group>
        <Group title="Pruebas que apuntan a User Stories inexistentes" count={unknown.length}>
          <ul className="list-none p-0">
            {unknown.map((finding, index) => (
              <li key={`${finding.issueKey}-${index}`}>
                <span className="font-bold">{finding.issueKey}</span> en{' '}
                {finding.ref ? (
                  <a
                    href={finding.ref.url}
                    target="_blank"
                    rel="noreferrer"
                    className={`font-mono ${linkClass}`}
                  >
                    {finding.ref.label}
                  </a>
                ) : null}
              </li>
            ))}
          </ul>
        </Group>
        <Group title="Posibles errores de tipeo" count={typos.length}>
          <ul className="list-none p-0">
            {typos.map((finding, index) => (
              <li key={`${finding.foundKey}-${index}`}>
                {finding.rowId && byId.has(finding.rowId) ? (
                  <button
                    type="button"
                    onClick={() => onGoToRow(finding.rowId!)}
                    className={`font-mono ${linkClass}`}
                  >
                    {finding.foundKey}
                  </button>
                ) : (
                  <span className="font-mono">{finding.foundKey}</span>
                )}{' '}
                en {finding.ref && sourceText(finding.ref)}
              </li>
            ))}
          </ul>
        </Group>
      </Card>
    </section>
  );
}

function sourceText(ref: NonNullable<TraceFinding['ref']>) {
  if (ref.type === 'commit') {
    return (
      <>
        el commit <span className="font-mono">{ref.id.slice(0, 7)}</span>
      </>
    );
  }
  if (ref.type === 'pull_request') return <>el pull request #{ref.id}</>;
  if (ref.type === 'branch')
    return (
      <>
        la rama <span className="font-mono">{ref.id}</span>
      </>
    );
  return <span className="font-mono">{ref.label}</span>;
}
