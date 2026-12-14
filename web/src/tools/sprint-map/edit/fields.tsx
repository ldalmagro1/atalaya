import { useId, type ReactNode } from 'react';
import { describeApiError } from '../../../api/errorMessages';
import { Button } from '../../../components/Button';
import { ErrorBox } from '../../../components/ErrorBox';
import { fieldClass } from '../../../components/fieldClass';
import { useAsync } from '../../../hooks/useAsync';
import { sprintMapApi, type RepoRef } from '../api';
import type { Editing } from './useEditing';

/** Campo de texto con su rótulo. */
export function TextField({
  label,
  value,
  onChange,
  multiline = false,
  number = false,
  ...rest
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  multiline?: boolean;
  number?: boolean;
  required?: boolean;
  maxLength?: number;
  placeholder?: string;
}): ReactNode {
  const id = useId();
  const common = {
    id,
    value,
    className: `${fieldClass} block w-full`,
    onChange: (event: { target: { value: string } }) => onChange(event.target.value),
  };
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="block font-bold">
        {label}
      </label>
      {multiline ? (
        <textarea {...common} {...rest} rows={6} />
      ) : (
        <input {...common} {...rest} {...(number ? { type: 'number', min: 0, step: 'any' } : {})} />
      )}
    </div>
  );
}

export const useEditOptions = (repo: RepoRef) =>
  useAsync((signal) => sprintMapApi.editOptions(repo, signal), [repo.owner, repo.name]);

export function assigneeOptions(
  people: { id: string; name: string }[],
  current?: { id: string; name: string } | null,
) {
  const listed = people.some((person) => person.id === current?.id);
  return [
    { value: '', label: 'Sin responsable' },
    ...(current && !listed ? [{ value: current.id, label: current.name }] : []),
    ...people.map((person) => ({ value: person.id, label: person.name })),
  ];
}

/** El pie de todo formulario: el cambio se revisa antes de tocar Jira. */
export function FormActions({
  editing,
  disabled = false,
  onCancel,
}: {
  editing: Editing;
  disabled?: boolean;
  onCancel: () => void;
}) {
  return (
    <div className="space-y-3">
      {editing.failure && (
        <ErrorBox title="No se pudo preparar el cambio">
          {describeApiError(editing.failure)}
        </ErrorBox>
      )}
      <div className="flex flex-wrap justify-end gap-2">
        <Button size="medium" variant="ghost" onClick={onCancel}>
          Cancelar
        </Button>
        <Button size="medium" type="submit" disabled={disabled || editing.busy}>
          {editing.busy ? 'Preparando…' : 'Revisar cambio'}
        </Button>
      </div>
    </div>
  );
}
