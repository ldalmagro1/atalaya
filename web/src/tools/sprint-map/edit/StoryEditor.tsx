import { useState } from 'react';
import type { SprintMapIssueDetail } from '@atalaya/contracts';
import { describeApiError } from '../../../api/errorMessages';
import { Button } from '../../../components/Button';
import { ErrorBox } from '../../../components/ErrorBox';
import { Notice } from '../../../components/Notice';
import { useAsync } from '../../../hooks/useAsync';
import { sprintMapApi, type RepoRef } from '../api';
import { warningText } from '../format';
import { Dropdown } from './Dropdown';
import { assigneeOptions, FormActions, TextField, useEditOptions } from './fields';
import type { Editing } from './useEditing';

/** Edición de los campos de una historia en su panel: solo viaja lo que se cambió. */
export function StoryEditor({
  repo,
  detail,
  editing,
  onCancel,
}: {
  repo: RepoRef;
  detail: SprintMapIssueDetail;
  editing: Editing;
  onCancel: () => void;
}) {
  const { issue } = detail;
  const options = useEditOptions(repo);
  const transitions = useAsync(
    (signal) => sprintMapApi.transitions(repo, issue.key, signal),
    [repo.owner, repo.name, issue.key],
  );
  // Lo que había al abrir el formulario, para saber qué cambió la persona.
  const [initial] = useState({
    title: issue.summary,
    description: issue.description ?? '',
    points: issue.points === null ? '' : String(issue.points),
    assignee: issue.assignee?.id ?? '',
    status: issue.status.name,
  });
  const [values, setValues] = useState(initial);
  const set = (field: keyof typeof initial) => (value: string) =>
    setValues((current) => ({ ...current, [field]: value }));
  const changed = (field: keyof typeof initial) => values[field] !== initial[field];

  const statuses = [
    initial.status,
    ...(transitions.data?.statuses ?? [])
      .map((status) => status.name)
      .filter((name) => name !== initial.status),
  ];
  const dirty = (Object.keys(initial) as (keyof typeof initial)[]).some(changed);
  const failed = options.error ?? transitions.error;

  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        void editing.propose({
          type: 'update',
          key: issue.key,
          changes: {
            ...(changed('title') ? { title: values.title.trim() } : {}),
            ...(changed('description') ? { description: values.description } : {}),
            ...(changed('points')
              ? { points: values.points.trim() ? Number(values.points) : null }
              : {}),
            ...(changed('assignee') ? { assigneeId: values.assignee || null } : {}),
          },
          ...(changed('status') ? { status: values.status } : {}),
        });
      }}
    >
      {options.data?.warnings.map((code) => (
        <Notice key={code} variant="info">
          {warningText(code)}
        </Notice>
      ))}
      {failed && (
        <ErrorBox title="No se pudieron leer las opciones de Jira">
          {describeApiError(failed)}
        </ErrorBox>
      )}
      <TextField
        label="Título"
        value={values.title}
        onChange={set('title')}
        required
        maxLength={255}
      />
      <TextField label="Puntos" value={values.points} onChange={set('points')} number />
      <Dropdown
        label="Responsable"
        value={values.assignee}
        options={assigneeOptions(options.data?.assignees ?? [], issue.assignee)}
        onChange={set('assignee')}
      />
      <Dropdown
        label="Estado"
        value={values.status}
        options={statuses.map((name) => ({ value: name, label: name }))}
        onChange={set('status')}
      />
      {issue.descriptionLocked ? (
        <Notice variant="info">
          La descripción tiene un formato (casillas, menciones, paneles u otro) que se perdería al
          guardarla desde aquí: edítala en Jira.
        </Notice>
      ) : (
        <TextField
          label="Descripción"
          value={values.description}
          onChange={set('description')}
          multiline
          maxLength={32000}
        />
      )}
      <FormActions
        editing={editing}
        disabled={!dirty || !values.title.trim()}
        onCancel={onCancel}
      />
    </form>
  );
}

/** Las acciones de la historia que no son campos: editar, bloquear y mover. */
export function StoryActions({
  detail,
  editing,
  onEdit,
}: {
  detail: SprintMapIssueDetail;
  editing: Editing;
  onEdit: () => void;
}) {
  const { key } = detail.issue;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        {editing.own(key) && (
          <Button size="small" variant="secondary" onClick={onEdit}>
            Editar
          </Button>
        )}
        <Button
          size="small"
          variant="secondary"
          onClick={() => editing.openForm({ kind: 'block', key })}
        >
          Agregar bloqueo
        </Button>
        {editing.own(key) && (
          <Button
            size="small"
            variant="secondary"
            disabled={editing.busy}
            onClick={() => void editing.propose({ type: 'move', key, destination: 'next' })}
          >
            Mover al sprint siguiente
          </Button>
        )}
        {editing.own(key) && detail.sprint && (
          <Button
            size="small"
            variant="secondary"
            disabled={editing.busy}
            onClick={() => void editing.propose({ type: 'move', key, destination: 'backlog' })}
          >
            Mover al backlog
          </Button>
        )}
      </div>
    </div>
  );
}
