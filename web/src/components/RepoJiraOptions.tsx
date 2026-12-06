import { useState } from 'react';
import type { FormEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  DEFAULT_BLOCK_LINK_TYPE,
  type JiraConfig,
  type JiraOptionsResponse,
  type TaskBoardType,
  type TaskStatusCategory,
} from '@atalaya/contracts';
import { api } from '../api/client';
import { describeApiError } from '../api/errorMessages';
import { useAsync } from '../hooks/useAsync';
import { Button } from './Button';
import { Checkbox } from './Checkbox';
import { ErrorBox } from './ErrorBox';
import { Notice } from './Notice';
import { SelectField } from './SelectField';
import { Spinner } from './Spinner';
import { Switch } from './Switch';

const BOARD_TYPES: Record<TaskBoardType, string> = { scrum: 'Scrum', kanban: 'Kanban' };

const CATEGORIES: Record<TaskStatusCategory, string> = {
  todo: 'por hacer',
  in_progress: 'en curso',
  done: 'terminado',
};

interface Props {
  repoId: number;
  /** Configuración de Jira guardada; el componente se vuelve a montar si cambia el proyecto. */
  initial: JiraConfig;
  onSaved: (jira: JiraConfig) => void;
}

/** Particularidades del proyecto vinculado: se eligen de lo que Jira ofrece. */
export function RepoJiraOptions(props: Props) {
  const { repoId, initial } = props;
  const options = useAsync((signal) => api.jiraOptions(repoId, signal), [repoId]);

  return (
    <div className="space-y-3 border-t border-background-300 pt-3">
      <h3 className="text-base">Configuración de {initial.projectKey}</h3>
      {options.loading ? (
        <Spinner label="Leyendo las opciones de Jira…" />
      ) : options.error ? (
        <Notice
          variant="error"
          action={
            <Button variant="secondary" onClick={options.reload}>
              Reintentar
            </Button>
          }
        >
          {describeApiError(options.error)}
        </Notice>
      ) : (
        options.data && <OptionsForm {...props} options={options.data} />
      )}
    </div>
  );
}

/**
 * El vínculo de bloqueo es el que se lee «is blocked by» (o «blocked by»), preferido el que Jira
 * trae de fábrica; si ninguno se lee así, queda el nombre por defecto.
 */
function blockLinkType({ linkTypes }: JiraOptionsResponse): string {
  const blocking = linkTypes.filter((type) =>
    [type.inward, type.outward].some((text) => /\bblocked by\b/i.test(text)),
  );
  const standard = blocking.find((type) => type.name === DEFAULT_BLOCK_LINK_TYPE);
  return (standard ?? blocking[0])?.name ?? DEFAULT_BLOCK_LINK_TYPE;
}

/**
 * Lo que cuenta como cambio: no el orden en que se marcaron los estados, ni el campo de puntos ni
 * el vínculo de bloqueo, que no están en la pantalla y se guardan junto con lo demás.
 */
const comparable = (jira: JiraConfig) =>
  JSON.stringify({
    ...jira,
    storyPointsField: null,
    blockLinkType: null,
    doneStatuses: [...jira.doneStatuses].sort(),
  });

/** El orden en que se marcaron los estados no cuenta como cambio. */
const sortedStatuses = (jira: JiraConfig) => JSON.stringify([...jira.doneStatuses].sort());

/** Los campos de la pantalla que el usuario cambió respecto de lo guardado que ella conoce. */
function changedFields(saved: JiraConfig, draft: JiraConfig): Partial<JiraConfig> {
  const changes: Partial<JiraConfig> = {};
  if (draft.boardId !== saved.boardId) changes.boardId = draft.boardId;
  if (draft.writeEnabled !== saved.writeEnabled) changes.writeEnabled = draft.writeEnabled;
  if (sortedStatuses(draft) !== sortedStatuses(saved)) changes.doneStatuses = draft.doneStatuses;
  return changes;
}

type Result = { status: 'saved' } | { status: 'failed'; message: string } | null;

function OptionsForm({
  repoId,
  initial,
  onSaved,
  options,
}: Props & { options: JiraOptionsResponse }) {
  const [saved, setSaved] = useState(initial);
  const [draft, setDraft] = useState(initial);
  const [result, setResult] = useState<Result>(null);
  const [saving, setSaving] = useState(false);

  /** Lo que se guardaría: el campo de puntos y el vínculo de bloqueo salen de lo que informa Jira. */
  const next: JiraConfig = {
    ...draft,
    storyPointsField: options.pointsField?.id ?? null,
    blockLinkType: blockLinkType(options),
  };
  const dirty = comparable(next) !== comparable(saved);

  const change = (values: Partial<JiraConfig>) => {
    setDraft((current) => ({ ...current, ...values }));
    setResult(null);
  };

  // Un estado guardado que Jira ya no informa se sigue mostrando, para poder desmarcarlo.
  const known = new Set(options.statuses.map((status) => status.name));
  const statuses = [
    ...options.statuses.map(({ name, category }) => ({ name, hint: CATEGORIES[category] })),
    ...saved.doneStatuses
      .filter((name) => !known.has(name))
      .map((name) => ({ name, hint: 'no figura en Jira' })),
  ];

  const toggleStatus = (name: string, checked: boolean) =>
    change({
      doneStatuses: checked
        ? [...draft.doneStatuses, name]
        : draft.doneStatuses.filter((other) => other !== name),
    });

  const save = async (event: FormEvent) => {
    event.preventDefault();
    setResult(null);
    setSaving(true);
    try {
      // La ruta reemplaza la config entera: se relee para no pisar lo guardado entretanto.
      const { config } = await api.repo(repoId);
      const latest = config.jira;
      if (latest?.projectKey !== next.projectKey) {
        setResult({
          status: 'failed',
          message: 'El proyecto vinculado cambió entretanto. Recarga la página.',
        });
        return;
      }
      // Sobre lo recién leído solo van los cambios hechos acá: lo que otro cambió entretanto
      // (otra pestaña, la API) se conserva, también la escritura.
      const merged: JiraConfig = {
        ...latest,
        ...changedFields(saved, draft),
        storyPointsField: next.storyPointsField,
        blockLinkType: next.blockLinkType,
      };
      const updated = await api.saveRepoConfig(repoId, { ...config, jira: merged });
      const jira = updated.config.jira ?? merged;
      setSaved(jira);
      setDraft(jira);
      setResult({ status: 'saved' });
      onSaved(jira);
    } catch (reason) {
      setResult({ status: 'failed', message: describeApiError(reason) });
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={save} noValidate aria-label={`Configuración de ${initial.projectKey}`}>
      <fieldset disabled={saving} className="min-w-0 space-y-4">
        <SelectField
          label="Tablero de los sprints"
          value={draft.boardId ?? ''}
          options={[
            { value: '', label: 'Sin elegir' },
            ...options.boards.map((board) => ({
              value: board.id,
              label: `${board.name} (${BOARD_TYPES[board.type]})`,
            })),
          ]}
          onChange={(value) => change({ boardId: value || null })}
        />
        <fieldset className="space-y-2">
          <legend className="font-bold">Estados terminados</legend>
          <p className="text-sm text-text-600">
            Sin marcar ninguno cuentan los estados que Jira clasifica como terminados.
          </p>
          <ul className="flex flex-wrap gap-x-5 gap-y-2">
            {statuses.map(({ name, hint }) => (
              <li key={name}>
                <label className="flex cursor-pointer items-center gap-2">
                  <Checkbox
                    checked={draft.doneStatuses.includes(name)}
                    onChange={(event) => toggleStatus(name, event.target.checked)}
                  />
                  <span>
                    {name} <span className="text-sm text-text-600">({hint})</span>
                  </span>
                </label>
              </li>
            ))}
          </ul>
        </fieldset>

        <div className="space-y-1">
          <Switch
            label="Escritura en Jira"
            checked={draft.writeEnabled}
            onChange={(writeEnabled) => change({ writeEnabled })}
          />
          <p className="text-sm text-text-600">
            Permite que las herramientas propongan cambios en Jira. Cada cambio se confirma antes de
            aplicarse.{' '}
            <Link
              to={`/repos/${repoId}/backlog-changes`}
              className="text-accent-600 hover:text-accent-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500"
            >
              Ver el historial de cambios
            </Link>
            .
          </p>
        </div>

        {result?.status === 'failed' && (
          <ErrorBox title="No se pudo guardar">{result.message}</ErrorBox>
        )}
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" disabled={!dirty}>
            Guardar configuración
          </Button>
          {saving && <Spinner label="Guardando…" />}
          {result?.status === 'saved' && (
            <p role="status" className="text-text-800">
              Configuración de Jira guardada.
            </p>
          )}
        </div>
      </fieldset>
    </form>
  );
}
