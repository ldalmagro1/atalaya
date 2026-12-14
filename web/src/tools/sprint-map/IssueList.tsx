import { useCallback, useEffect, useRef, useState } from 'react';
import { NO_SPRINT, type SprintMapIssueList } from '@atalaya/contracts';
import { describeApiError } from '../../api/errorMessages';
import { Button } from '../../components/Button';
import { buttonClass } from '../../components/buttonClass';
import { Checkbox } from '../../components/Checkbox';
import { ErrorBox } from '../../components/ErrorBox';
import { fieldClass } from '../../components/fieldClass';
import { MenuSelect, type MenuOption } from '../../components/MenuSelect';
import { Notice } from '../../components/Notice';
import { Spinner } from '../../components/Spinner';
import { useAsync } from '../../hooks/useAsync';
import { sprintMapApi, type ListQuery, type RepoRef } from './api';
import type { Editing } from './edit/useEditing';
import { isOlderThan, timeAgo, warningText } from './format';
import { StateBadge, StoryPanel } from './StoryPanel';

/** Cuánto se espera después de la última tecla antes de buscar. */
const SEARCH_DELAY_MS = 300;
const EPIC_TITLE_LENGTH = 40;

export const EMPTY_QUERY: ListQuery = {
  status: '',
  assignee: '',
  epic: '',
  sprint: '',
  unestimated: false,
  unassigned: false,
  blocked: false,
  q: '',
  page: 1,
};

const FLAGS = [
  { field: 'unestimated', label: 'Sin estimar' },
  { field: 'unassigned', label: 'Sin responsable' },
  { field: 'blocked', label: 'Bloqueadas' },
] as const;

const SPRINT_STATE = { future: 'próximo', active: 'activo', closed: 'cerrado' } as const;

const cell = 'border-b border-background-200 px-3 py-2 align-middle';
const open =
  'text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500';

const short = (text: string) =>
  text.length > EPIC_TITLE_LENGTH ? `${text.slice(0, EPIC_TITLE_LENGTH - 1)}…` : text;

/** La opción de no filtrar va primera; las demás son las que hay en el proyecto. */
const choices = (all: string, options: MenuOption[]) => [{ value: '', label: all }, ...options];

function Filters({
  query,
  options,
  onChange,
}: {
  query: ListQuery;
  options: SprintMapIssueList['options'] | undefined;
  onChange: (change: Partial<ListQuery>) => void;
}) {
  const [text, setText] = useState(query.q);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  useEffect(() => {
    if (text === query.q) return;
    const timer = setTimeout(() => onChangeRef.current({ q: text }), SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [text, query.q]);

  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-background-200 px-4 py-3">
      <input
        type="search"
        aria-label="Buscar por clave o texto"
        placeholder="Buscar por clave o texto"
        value={text}
        maxLength={200}
        onChange={(event) => setText(event.target.value)}
        className={`${fieldClass} w-64 max-w-full`}
      />
      <MenuSelect
        label="Estado"
        value={query.status}
        options={choices(
          'Todos',
          (options?.statuses ?? []).map((name) => ({ value: name, label: name })),
        )}
        onChange={(status) => onChange({ status })}
      />
      <MenuSelect
        label="Responsable"
        value={query.assignee}
        options={choices(
          'Todos',
          (options?.assignees ?? []).map(({ id, name }) => ({ value: id, label: name })),
        )}
        onChange={(assignee) => onChange({ assignee })}
      />
      <MenuSelect
        label="Épica"
        value={query.epic}
        options={choices(
          'Todas',
          (options?.epics ?? []).map(({ key, title }) => ({
            value: key,
            label: title ? `${key} · ${short(title)}` : key,
          })),
        )}
        onChange={(epic) => onChange({ epic })}
      />
      <MenuSelect
        label="Sprint"
        value={query.sprint}
        options={choices('Todos', [
          { value: NO_SPRINT, label: 'Sin sprint' },
          ...(options?.sprints ?? []).map((sprint) => ({
            value: sprint.id,
            label: `${sprint.name} (${SPRINT_STATE[sprint.state]})`,
          })),
        ])}
        onChange={(sprint) => onChange({ sprint })}
      />
      {FLAGS.map(({ field, label }) => (
        <label key={field} className="flex cursor-pointer items-center gap-2">
          <Checkbox
            checked={query[field]}
            onChange={(event) => onChange({ [field]: event.target.checked })}
          />
          {label}
        </label>
      ))}
    </div>
  );
}

function Table({ list, onOpen }: { list: SprintMapIssueList; onOpen: (key: string) => void }) {
  return (
    <div className="overflow-x-auto px-4">
      <table className="w-full border-collapse text-left">
        <thead>
          <tr>
            {['Key', 'Título', 'Estado', 'Responsable', 'Puntos'].map((title) => (
              <th key={title} scope="col" className={`${cell} font-bold`}>
                {title}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {list.issues.map((issue) => (
            <tr key={issue.key}>
              <td className={`${cell} whitespace-nowrap`}>
                <button
                  type="button"
                  data-node-key={issue.key}
                  onClick={() => onOpen(issue.key)}
                  className={`${open} font-bold text-accent-600 hover:text-accent-700`}
                >
                  {issue.key}
                </button>
              </td>
              <td className={`${cell} min-w-64 break-words`}>{issue.title}</td>
              <td className={`${cell} whitespace-nowrap`} title={issue.status.name}>
                <StateBadge status={issue.status} node={issue} />
              </td>
              <td className={cell}>{issue.assignee?.name ?? 'Sin responsable'}</td>
              <td className={`${cell} text-right`}>{issue.points ?? '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

interface Props {
  repo: RepoRef;
  /** Filtros y página: los guarda la pestaña, para que no se pierdan al cambiar de vista. */
  query: ListQuery;
  onQuery: (query: ListQuery) => void;
  staleAfterMinutes: number;
  /** El selector de vista, al principio de la barra. */
  toolbarStart: React.ReactNode;
  editing: Editing;
}

/** Todos los issues del proyecto, con filtros, búsqueda y páginas. Solo lee de Jira. */
export function IssueList({
  repo,
  query,
  onQuery,
  staleAfterMinutes,
  toolbarStart,
  editing,
}: Props) {
  const [selected, setSelected] = useState<string | null>(null);
  const forceRefresh = useRef(false);
  const list = useAsync(
    (signal) => {
      const refresh = forceRefresh.current;
      forceRefresh.current = false;
      return sprintMapApi.issues(repo, query, refresh, signal);
    },
    [repo.owner, repo.name, JSON.stringify(query)],
  );
  const { data, reload } = list;
  const refresh = () => {
    forceRefresh.current = true;
    reload();
  };

  // Igual que el mapa: si lo primero que llega es una lectura vieja, se vuelve a leer una vez.
  const checkedAge = useRef(false);
  useEffect(() => {
    if (!data || checkedAge.current) return;
    checkedAge.current = true;
    if (isOlderThan(data.readAt, staleAfterMinutes, Date.now())) {
      forceRefresh.current = true;
      reload();
    }
  }, [data, staleAfterMinutes, reload]);

  // Tras aplicar un cambio, el listado se vuelve a leer de Jira.
  const seenVersion = useRef(editing.version);
  useEffect(() => {
    if (seenVersion.current === editing.version) return;
    seenVersion.current = editing.version;
    forceRefresh.current = true;
    reload();
  }, [editing.version, reload]);

  const change = (next: Partial<ListQuery>) => onQuery({ ...query, page: 1, ...next });

  const selectedRef = useRef(selected);
  selectedRef.current = selected;
  const container = useRef<HTMLDivElement>(null);
  const closePanel = useCallback((restoreFocus: boolean) => {
    const key = selectedRef.current;
    setSelected(null);
    if (!restoreFocus) return;
    const buttons = container.current?.querySelectorAll<HTMLElement>('[data-node-key]') ?? [];
    Array.from(buttons)
      .find((button) => button.dataset.nodeKey === key)
      ?.focus();
  }, []);

  // Lo bloqueado de todo el proyecto, no solo de la página; el color sale del estado de Jira.
  const blocked = new Map(
    (data?.blockedKeys ?? []).map((key) => [key, { blocked: true, phase: null }]),
  );
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  return (
    <div ref={container}>
      <div
        // Con el panel abierto, la página se corre para que la tabla no quede tapada.
        className={`space-y-6 ${selected ? 'mr-[max(0px,calc(30rem-(100vw-100%)/2))]' : ''}`}
      >
        {data?.stale && (
          <Notice variant="warning">
            Jira no respondió: se muestra la última lectura guardada.
          </Notice>
        )}
        {data?.warnings.map((code) => (
          <Notice key={code} variant="info">
            {warningText(code)}
          </Notice>
        ))}
        <section
          aria-label="Listado del proyecto"
          aria-busy={list.loading}
          className="rounded-xl border border-background-200 bg-background-100 shadow-sm"
        >
          <div data-keep-detail>
            <div className="flex flex-wrap items-center gap-2 border-b border-background-200 px-4 py-3">
              {toolbarStart}
              <span className="flex-1" />
              {data && (
                <span className="text-sm text-text-600">
                  Leído de Jira {timeAgo(data.readAt, Date.now())}
                </span>
              )}
              <button
                type="button"
                disabled={list.loading}
                onClick={refresh}
                className={buttonClass('secondary', '', 'small')}
              >
                Actualizar
              </button>
            </div>
            <Filters query={query} options={data?.options} onChange={change} />
          </div>

          {list.error && (
            <div className="p-4">
              <ErrorBox title="No se pudo cargar el listado">
                <p>{describeApiError(list.error)}</p>
                <Button variant="secondary" className="mt-2" onClick={reload}>
                  Reintentar
                </Button>
              </ErrorBox>
            </div>
          )}
          {!data ? (
            list.loading && (
              <div className="px-4 py-8">
                <Spinner label="Leyendo el proyecto…" />
              </div>
            )
          ) : data.total === 0 ? (
            <p className="px-4 py-8 text-text-600">Nada coincide con los filtros.</p>
          ) : (
            <>
              <Table list={data} onOpen={setSelected} />
              <div
                data-keep-detail
                className="flex flex-wrap items-center justify-between gap-2 px-4 py-3"
              >
                <span role="status" className="text-sm text-text-600">
                  {data.total} {data.total === 1 ? 'resultado' : 'resultados'} · página {data.page}{' '}
                  de {pages}
                </span>
                <div className="flex gap-1">
                  <button
                    type="button"
                    disabled={data.page <= 1 || list.loading}
                    onClick={() => onQuery({ ...query, page: data.page - 1 })}
                    className={buttonClass('secondary', '', 'small')}
                  >
                    Anterior
                  </button>
                  <button
                    type="button"
                    disabled={data.page >= pages || list.loading}
                    onClick={() => onQuery({ ...query, page: data.page + 1 })}
                    className={buttonClass('secondary', '', 'small')}
                  >
                    Siguiente
                  </button>
                </div>
              </div>
            </>
          )}
        </section>
      </div>
      {selected && (
        <StoryPanel
          repo={repo}
          storyKey={selected}
          nodes={blocked}
          onOpen={setSelected}
          onClose={closePanel}
          editing={editing}
        />
      )}
    </div>
  );
}
