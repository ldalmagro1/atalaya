import type { TraceFinding, TraceRow, TaskSprint } from '@atalaya/contracts';
import { Button } from '../../components/Button';
import { Checkbox } from '../../components/Checkbox';
import { MenuSelect, type MenuOption } from '../../components/MenuSelect';
import { fieldClass } from '../../components/fieldClass';
import { StatusPill, STATUS_LABEL, STATUS_ORDER } from './status';
import {
  ALL,
  implementation,
  isFiltered,
  rowLabel,
  rowMeta,
  rowTitle,
  tests,
  type Filters,
  type PageInfo,
} from './view';

const HEADERS = [
  ['Clave', 'w-[11%]'],
  ['User Story', 'w-[35%]'],
  ['Implementación', 'w-[18%]'],
  ['Pruebas', 'w-[17%]'],
  ['Estado', 'w-[15%]'],
] as const;

const cell = 'border-b border-background-200 px-3 py-2 text-left align-middle';

function Pagination({
  page,
  pages,
  onPage,
}: {
  page: number;
  pages: number;
  onPage: (page: number) => void;
}) {
  return (
    <nav aria-label="Páginas" className="flex items-center gap-1">
      <Button
        variant="secondary"
        size="small"
        disabled={page <= 1}
        onClick={() => onPage(page - 1)}
      >
        Anterior
      </Button>
      {Array.from({ length: pages }, (_, index) => index + 1).map((number) => (
        <Button
          key={number}
          variant="ghost"
          size="small"
          aria-label={`Página ${number}`}
          aria-current={number === page ? 'page' : undefined}
          className={number === page ? 'bg-background-200 font-bold text-text-900' : ''}
          onClick={() => onPage(number)}
        >
          {number}
        </Button>
      ))}
      <Button
        variant="secondary"
        size="small"
        disabled={page >= pages}
        onClick={() => onPage(page + 1)}
      >
        Siguiente
      </Button>
    </nav>
  );
}

export interface MatrixTableProps {
  rows: readonly TraceRow[];
  findings: readonly TraceFinding[];
  sprints: readonly TaskSprint[];
  baseBranch: string | null;
  filters: Filters;
  onFilters: (filters: Filters) => void;
  epics: MenuOption[];
  sprintOptions: MenuOption[];
  info: PageInfo;
  filteredCount: number;
  page: number;
  onPage: (page: number) => void;
  selected: ReadonlySet<string>;
  onSelect: (id: string, on: boolean) => void;
  onSelectAll: (on: boolean) => void;
  onClearSelection: () => void;
  /** Hay un filtro de huecos activo: se avisa y se puede quitar. */
  onClearGaps: () => void;
  openId: string | null;
  onOpen: (id: string) => void;
}

/** La tabla de la matriz con sus filtros, la selección y la paginación de 10 filas. */
export function MatrixTable(props: MatrixTableProps) {
  const { filters, onFilters, info, selected, openId } = props;
  const set = (change: Partial<Filters>) => onFilters({ ...filters, ...change });
  const statusOptions: MenuOption[] = [
    { value: ALL, label: 'Todos' },
    ...STATUS_ORDER.map((status) => ({ value: status, label: STATUS_LABEL[status] })),
  ];
  const pageIds = info.rows.map((row) => row.id);
  const allOnPage = pageIds.length > 0 && pageIds.every((id) => selected.has(id));
  const selectedKeys = props.rows.filter((row) => selected.has(row.id)).map((row) => rowLabel(row));
  const footer =
    info.pages === 1 && filters.status !== ALL && props.filteredCount > 0
      ? `${props.filteredCount} ${props.filteredCount === 1 ? 'fila' : 'filas'} · estado ${STATUS_LABEL[filters.status]}`
      : info.text;

  return (
    <section
      aria-label="Matriz"
      className="rounded-xl border border-background-200 bg-background-100 shadow-sm"
    >
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-background-200 px-4 py-3">
        <input
          type="search"
          aria-label="Buscar por clave o texto"
          placeholder="Buscar por clave o texto"
          value={filters.q}
          onChange={(event) => set({ q: event.target.value })}
          className={`${fieldClass} w-64 max-w-full`}
        />
        <MenuSelect
          label="Estado"
          value={filters.status}
          options={statusOptions}
          onChange={(value) => set({ status: value as Filters['status'] })}
        />
        <MenuSelect
          label="Épica"
          value={filters.epic}
          options={props.epics}
          onChange={(value) => set({ epic: value })}
        />
        <MenuSelect
          label="Sprint"
          value={filters.sprint}
          options={props.sprintOptions}
          onChange={(value) => set({ sprint: value })}
        />
      </div>

      {filters.gaps && (
        <div
          role="region"
          aria-label="Huecos"
          className="flex flex-wrap items-center justify-between gap-2 border-b border-background-200 px-4 py-3"
        >
          <span>
            <strong className="font-bold">Mostrando todos los huecos</strong>{' '}
            <span className="text-text-600">
              · terminados en Jira sin implementación e implementados sin pruebas
            </span>
          </span>
          <Button variant="ghost" size="medium" onClick={props.onClearGaps}>
            Quitar filtro
          </Button>
        </div>
      )}

      {selected.size > 0 && (
        <div
          role="region"
          aria-label="Selección"
          className="flex flex-wrap items-center justify-between gap-2 border-b border-background-200 px-4 py-3"
        >
          <span>
            <strong className="font-bold">
              {selected.size} {selected.size === 1 ? 'seleccionada' : 'seleccionadas'}
            </strong>{' '}
            <span className="text-text-600">· {selectedKeys.join(', ')}</span>
          </span>
          <Button variant="ghost" size="medium" onClick={props.onClearSelection}>
            Quitar selección
          </Button>
        </div>
      )}

      {info.rows.length === 0 ? (
        <p className="px-4 py-8 text-text-600">
          {isFiltered(filters) ? 'Nada coincide con los filtros.' : 'No hay filas para mostrar.'}
        </p>
      ) : (
        <div className="overflow-x-auto scrollbar-none px-4">
          <table className="w-full min-w-[760px] border-separate border-spacing-0 text-left">
            <thead>
              <tr>
                <th scope="col" className={`${cell} w-[4%]`}>
                  <Checkbox
                    aria-label="Seleccionar todas"
                    checked={allOnPage}
                    onChange={(event) => props.onSelectAll(event.target.checked)}
                  />
                </th>
                {HEADERS.map(([label, width]) => (
                  <th key={label} scope="col" className={`${cell} ${width} font-bold`}>
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {info.rows.map((row) => {
                const impl = implementation(row);
                const proof = tests(row, props.findings);
                const label = rowLabel(row);
                const on = selected.has(row.id);
                const firstPull = row.refs.find((ref) => ref.type === 'pull_request');
                return (
                  <tr
                    key={row.id}
                    data-row-id={row.id}
                    className={on || openId === row.id ? 'bg-background-200' : ''}
                  >
                    <td className={cell}>
                      <Checkbox
                        aria-label={`Seleccionar ${label}`}
                        checked={on}
                        onChange={(event) => props.onSelect(row.id, event.target.checked)}
                      />
                    </td>
                    <td className={`${cell} whitespace-nowrap`}>
                      {row.issue ? (
                        <button
                          type="button"
                          onClick={() => props.onOpen(row.id)}
                          aria-label={`Abrir el detalle de ${row.issue.key}`}
                          className="font-bold text-accent-600 hover:text-accent-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500"
                        >
                          {row.issue.key}
                        </button>
                      ) : (
                        <span className="text-text-600">—</span>
                      )}
                    </td>
                    <td className={`${cell} [overflow-wrap:anywhere]`}>
                      <div>
                        {row.issue ? (
                          <span>{rowTitle(row, props.baseBranch)}</span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => props.onOpen(row.id)}
                            className="text-left text-accent-600 hover:text-accent-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500"
                          >
                            {rowTitle(row, props.baseBranch)}
                          </button>
                        )}
                        <div className="text-sm text-text-600">{rowMeta(row, props.sprints)}</div>
                      </div>
                    </td>
                    <td className={cell}>
                      {impl.title ? (
                        <div>
                          <a
                            href={firstPull?.url}
                            target="_blank"
                            rel="noreferrer"
                            className="font-github text-accent-600 hover:text-accent-700"
                          >
                            {impl.title}
                          </a>
                          <div className="text-sm text-text-600">{impl.detail}</div>
                        </div>
                      ) : (
                        <span className="text-sm text-text-600">{impl.detail}</span>
                      )}
                    </td>
                    <td className={cell}>
                      {proof.first ? (
                        <div>
                          <a
                            href={proof.first.url}
                            target="_blank"
                            rel="noreferrer"
                            className="font-mono text-accent-600 hover:text-accent-700"
                          >
                            {proof.first.label}
                          </a>
                          <div className="text-sm text-text-600">{proof.detail}</div>
                        </div>
                      ) : (
                        <span className="text-sm text-text-600">{proof.detail}</span>
                      )}
                    </td>
                    <td className={`${cell} whitespace-nowrap`}>
                      <StatusPill status={row.status} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
        <span role="status" className="text-sm text-text-600">
          {footer}
        </span>
        {info.pages > 1 && (
          <Pagination page={props.page} pages={info.pages} onPage={props.onPage} />
        )}
      </div>
    </section>
  );
}
