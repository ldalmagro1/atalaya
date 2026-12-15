import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import type { Repo, TaskSprint } from '@atalaya/contracts';
import { describeApiError } from '../../api/errorMessages';
import { Button } from '../../components/Button';
import { buttonClass } from '../../components/buttonClass';
import { ErrorBox } from '../../components/ErrorBox';
import type { MenuOption } from '../../components/MenuSelect';
import { Notice } from '../../components/Notice';
import { Spinner } from '../../components/Spinner';
import { traceMatrixApi } from './api';
import { Findings } from './Findings';
import { warningText } from './format';
import { MatrixHeader } from './MatrixHeader';
import { MatrixTable } from './MatrixTable';
import { RowPanel } from './RowPanel';
import { useTraceMatrix, type ScanFailure } from './useTraceMatrix';
import {
  ALL,
  NO_EPIC,
  NO_FILTERS,
  NO_SPRINT,
  PAGE_SIZE,
  filterRows,
  gapRowIds,
  paginate,
  sprintName,
  statusCounts,
  type Filters,
} from './view';

/** Un bloque de aviso con su acción, para los estados en que no hay matriz que mostrar. */
function Fix({
  title,
  children,
  action,
}: {
  title: string;
  children: React.ReactNode;
  action: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-3 rounded-xl border border-text-600 bg-background-100 px-4 py-3">
      <div className="min-w-0 flex-1 basis-60">
        <p className="font-bold">{title}</p>
        <p className="text-sm text-text-600">{children}</p>
      </div>
      {action}
    </div>
  );
}

function settingsLink(repo: Repo, label: string) {
  return (
    <Link to={`/repos/${repo.id}/settings`} className={buttonClass('primary', '', 'medium')}>
      {label}
    </Link>
  );
}

function FailureView({
  repo,
  failure,
  onRetry,
}: {
  repo: Repo;
  failure: ScanFailure;
  onRetry: () => void;
}) {
  if (failure.code === 'JIRA_NOT_LINKED') {
    return (
      <Fix title="Falta el proyecto de Jira" action={settingsLink(repo, 'Vincular proyecto')}>
        La matriz cruza el código con las User Stories de un proyecto de Jira y este repositorio no
        tiene uno vinculado.
      </Fix>
    );
  }
  return (
    <ErrorBox title="No se pudo escanear el repositorio">
      <p>{failure.message}</p>
      <div className="mt-3">
        <Button variant="secondary" size="medium" onClick={onRetry}>
          Reintentar
        </Button>
      </div>
    </ErrorBox>
  );
}

/** Con `key` por repositorio: al cambiar de repo se empieza de cero (filtros, selección y detalle). */
export function TraceMatrixTab({ repo }: { repo: Repo }) {
  return <MatrixScreen key={`${repo.owner}/${repo.name}`} repo={repo} />;
}

function MatrixScreen({ repo }: { repo: Repo }) {
  const { state, scan, reload } = useTraceMatrix(repo);
  const { matrix } = state;
  const [sprints, setSprints] = useState<TaskSprint[]>([]);
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [openId, setOpenId] = useState<string | null>(null);

  // Los nombres de los sprints solo adornan: si no se pueden leer, se muestra su id.
  useEffect(() => {
    const controller = new AbortController();
    traceMatrixApi.sprints(repo, controller.signal).then(setSprints, () => undefined);
    return () => controller.abort();
  }, [repo.owner, repo.name]);

  const baseBranch = state.scan?.baseBranch ?? null;
  const rows = matrix?.rows ?? [];
  const findings = matrix?.findings ?? [];

  const gaps = useMemo(() => gapRowIds(findings), [findings]);
  const filtered = useMemo(
    () => filterRows(rows, filters, sprints, baseBranch, gaps),
    [rows, filters, sprints, baseBranch, gaps],
  );
  const info = useMemo(() => paginate(filtered, page), [filtered, page]);
  const currentPage = Math.min(page, info.pages);
  const counts = useMemo(() => statusCounts(rows), [rows]);

  const epics = useMemo<MenuOption[]>(() => {
    const found = new Map<string, string>();
    let without = false;
    for (const row of rows) {
      if (!row.issue) continue;
      if (row.issue.epic) found.set(row.issue.epic.key, row.issue.epic.summary);
      else without = true;
    }
    return [
      { value: ALL, label: 'Todas' },
      ...[...found].map(([key, summary]) => ({ value: key, label: summary })),
      ...(without ? [{ value: NO_EPIC, label: 'Sin épica' }] : []),
    ];
  }, [rows]);

  const sprintOptions = useMemo<MenuOption[]>(() => {
    const ids = new Set<string>();
    let without = false;
    for (const row of rows) {
      if (!row.issue) continue;
      if (row.issue.sprintIds.length === 0) without = true;
      for (const id of row.issue.sprintIds) ids.add(id);
    }
    return [
      { value: ALL, label: 'Todos' },
      ...[...ids].map((id) => ({ value: id, label: sprintName(id, sprints) })),
      ...(without ? [{ value: NO_SPRINT, label: 'Sin sprint' }] : []),
    ];
  }, [rows, sprints]);

  const changeFilters = useCallback((next: Filters) => {
    setFilters(next);
    setPage(1);
  }, []);

  const tableTop = useRef<HTMLDivElement>(null);
  /** «Ver arriba»: la tabla con todos los huecos, a la vista. */
  const showGaps = useCallback(() => {
    changeFilters({ ...NO_FILTERS, gaps: true });
    requestAnimationFrame(() => tableTop.current?.scrollIntoView?.({ block: 'start' }));
  }, [changeFilters]);

  const openRow = rows.find((row) => row.id === openId) ?? null;

  const goToRow = useCallback(
    (rowId: string) => {
      const index = rows.findIndex((row) => row.id === rowId);
      if (index < 0) return;
      setFilters(NO_FILTERS);
      setPage(Math.floor(index / PAGE_SIZE) + 1);
      setOpenId(rowId);
      // La fila existe recién cuando la página se dibujó con los filtros limpios.
      requestAnimationFrame(() =>
        [...document.querySelectorAll<HTMLElement>('[data-row-id]')]
          .find((el) => el.dataset.rowId === rowId)
          ?.scrollIntoView?.({ block: 'center' }),
      );
    },
    [rows],
  );

  const select = useCallback((id: string, on: boolean) => {
    setSelected((current) => {
      const next = new Set(current);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  }, []);
  const selectAll = (on: boolean) =>
    setSelected((current) => {
      const next = new Set(current);
      for (const row of info.rows) {
        if (on) next.add(row.id);
        else next.delete(row.id);
      }
      return next;
    });

  // Una matriz nueva puede ya no tener las filas elegidas.
  useEffect(() => {
    const ids = new Set(rows.map((row) => row.id));
    setSelected((current) => new Set([...current].filter((id) => ids.has(id))));
    setOpenId((current) => (current && ids.has(current) ? current : null));
  }, [matrix?.matrixId]);

  if (state.loading && !matrix) {
    return <Spinner label="Cargando la matriz…" />;
  }
  if (state.loadError && !matrix) {
    return (
      <ErrorBox title="No se pudo cargar la matriz">
        <p>{describeApiError(state.loadError)}</p>
        <div className="mt-3">
          <Button variant="secondary" size="medium" onClick={reload}>
            Reintentar
          </Button>
        </div>
      </ErrorBox>
    );
  }
  if (!matrix) {
    if (state.scanning) return <Spinner label="Escaneando el repositorio…" />;
    if (state.failure) return <FailureView repo={repo} failure={state.failure} onRetry={scan} />;
    return (
      <Fix
        title="Todavía no se escaneó este repositorio"
        action={
          <Button size="medium" onClick={scan}>
            Escanear el repositorio
          </Button>
        }
      >
        El escaneo busca las claves del proyecto en ramas, commits, pull requests y archivos de
        prueba. Solo lee: no cambia nada en GitHub ni en Jira.
      </Fix>
    );
  }

  return (
    <>
      <div
        className="space-y-6"
        style={openRow ? { marginRight: 'max(0px, calc(30rem - (100vw - 100%) / 2))' } : undefined}
      >
        {state.failure && (
          <Notice
            variant="error"
            action={
              <Button variant="secondary" onClick={scan}>
                Reintentar
              </Button>
            }
          >
            El último escaneo falló ({state.failure.message}). Se muestra la matriz guardada.
          </Notice>
        )}
        {matrix.stale && (
          <Notice variant="warning">
            Jira no respondió: la matriz usa las User Stories que se leyeron antes.
          </Notice>
        )}
        {matrix.warnings.map((code) => (
          <Notice key={code} variant="info">
            {warningText(code)}
          </Notice>
        ))}
        <MatrixHeader
          matrix={matrix}
          scan={state.scan}
          counts={counts}
          filters={filters}
          onStatus={(status) => changeFilters({ ...filters, status })}
          scanning={state.scanning}
          onScan={scan}
        />
        <div ref={tableTop} className="scroll-mt-4" />
        <MatrixTable
          rows={rows}
          findings={findings}
          sprints={sprints}
          baseBranch={baseBranch}
          filters={filters}
          onFilters={changeFilters}
          epics={epics}
          sprintOptions={sprintOptions}
          info={info}
          filteredCount={filtered.length}
          page={currentPage}
          onPage={setPage}
          selected={selected}
          onSelect={select}
          onSelectAll={selectAll}
          onClearSelection={() => setSelected(new Set())}
          onClearGaps={() => changeFilters({ ...filters, gaps: false })}
          openId={openId}
          onOpen={setOpenId}
        />
        <Findings
          rows={rows}
          findings={findings}
          baseBranch={baseBranch}
          onGoToRow={goToRow}
          onShowGaps={showGaps}
        />
      </div>
      {openRow && (
        <RowPanel
          row={openRow}
          findings={findings}
          sprints={sprints}
          baseBranch={baseBranch}
          scannedAt={matrix.scannedAt}
          onClose={() => setOpenId(null)}
        />
      )}
    </>
  );
}
