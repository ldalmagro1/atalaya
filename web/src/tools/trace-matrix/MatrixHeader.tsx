import type { TraceScanSummary } from '@atalaya/contracts';
import { Button } from '../../components/Button';
import { PILL, STATUS_CLASS, STATUS_LABEL, STATUS_ORDER } from './status';
import type { DoneMatrix } from './useTraceMatrix';
import { coverageDelta, formatScanTime } from './format';
import { ALL, type Filters } from './view';
import type { TraceRowStatus } from '@atalaya/contracts';

/** Encabezado de la matriz: cobertura, escaneo y un botón por estado que filtra la tabla. */
export function MatrixHeader({
  matrix,
  scan,
  counts,
  filters,
  onStatus,
  scanning,
  onScan,
}: {
  matrix: DoneMatrix;
  scan: TraceScanSummary | null;
  counts: Record<TraceRowStatus, number>;
  filters: Filters;
  onStatus: (status: TraceRowStatus | typeof ALL) => void;
  scanning: boolean;
  onScan: () => void;
}) {
  const { coverage } = matrix;
  const percent = coverage.percent;
  const delta = coverageDelta(percent, matrix.previousPercent);
  const scanned = [
    `Escaneo de ${formatScanTime(matrix.scannedAt)}`,
    scan ? `rama ${scan.baseBranch}` : null,
    scan ? `${scan.testFiles} archivos de prueba` : null,
  ]
    .filter(Boolean)
    .join(' · ');
  return (
    <section aria-label="Cobertura" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <div className="flex min-w-0 flex-1 basis-72 flex-col gap-1">
          <h2 className="font-heading text-xl font-bold">Matriz de trazabilidad</h2>
          <div className="flex flex-wrap gap-x-3 gap-y-1">
            <span>
              <strong className="font-bold">{percent === null ? '—' : `${percent} %`}</strong>{' '}
              <span className="text-text-600">de cobertura</span>
            </span>
            <span>
              <strong className="font-bold">
                {coverage.byStatus.covered} / {coverage.total}
              </strong>{' '}
              <span className="text-text-600">User Stories cubiertas</span>
            </span>
            {delta && <span className="text-text-600">{delta}</span>}
          </div>
          <span className="text-sm text-text-600">
            {scanned}
            {scanning && ' · Escaneando de nuevo…'}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button onClick={onScan} disabled={scanning}>
            Escanear de nuevo
          </Button>
        </div>
      </div>
      <div
        role="progressbar"
        aria-label="Cobertura de trazabilidad"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent ?? 0}
        aria-valuetext={percent === null ? 'Sin User Stories' : `${percent} % cubierto`}
        className="h-2 overflow-hidden rounded-xl bg-background-200"
      >
        <div className="h-2 bg-primary-500" style={{ width: `${percent ?? 0}%` }} />
      </div>
      <div role="group" aria-label="Filtrar por estado" className="flex flex-wrap gap-2">
        {STATUS_ORDER.map((status) => {
          const on = filters.status === status;
          return (
            <button
              key={status}
              type="button"
              aria-pressed={on}
              onClick={() => onStatus(on ? ALL : status)}
              className={`${PILL} ${STATUS_CLASS[status]} cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 ${
                on ? 'ring-2 ring-accent-600 ring-offset-2 ring-offset-background-100' : ''
              }`}
            >
              {STATUS_LABEL[status]} · {counts[status]}
            </button>
          );
        })}
      </div>
    </section>
  );
}
