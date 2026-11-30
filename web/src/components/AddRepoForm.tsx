import { useId, useState } from 'react';
import type { FormEvent } from 'react';
import type { Repo } from '@atalaya/contracts';
import { ApiRequestError, api } from '../api/client';
import { describeApiError } from '../api/errorMessages';
import { Button } from './Button';
import { GitHubIcon } from './GitHub';

/** `owner/nombre` en sus dos partes; `null` si no tiene esa forma. */
function parseFullName(value: string) {
  const [owner, name, ...rest] = value.trim().split('/');
  return owner && name && rest.length === 0 ? { owner, name } : null;
}

export function AddRepoForm({ onAdded }: { onAdded: (repo: Repo) => void }) {
  const inputId = useId();
  const errorId = useId();
  const [value, setValue] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const body = parseFullName(value);
    if (!body) {
      setError(
        describeApiError(new ApiRequestError({ code: 'VALIDATION_ERROR', message: '' }, 400)),
      );
      return;
    }
    setError(null);
    setSaving(true);
    try {
      const repo = await api.createRepo(body);
      setValue('');
      onAdded(repo);
    } catch (reason) {
      setError(describeApiError(reason));
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={submit} noValidate className="space-y-2">
      <label htmlFor={inputId} className="flex items-center gap-2 font-github font-bold">
        <GitHubIcon />
        Repositorio de GitHub
      </label>
      <div className="flex flex-wrap gap-2">
        <input
          id={inputId}
          type="text"
          value={value}
          onChange={(event) => setValue(event.target.value)}
          placeholder="owner/nombre"
          autoComplete="off"
          spellCheck={false}
          aria-invalid={error !== null}
          aria-describedby={error ? errorId : undefined}
          className="min-w-0 flex-1 rounded-xl border border-background-300 bg-background-50 px-3 py-2 text-text-900 placeholder:text-text-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 aria-[invalid=true]:border-text-900 aria-[invalid=true]:ring-1 aria-[invalid=true]:ring-text-900"
        />
        <Button type="submit" disabled={saving}>
          {saving ? 'Agregando…' : 'Agregar repositorio'}
        </Button>
      </div>
      {error && (
        <p
          id={errorId}
          role="alert"
          className={`font-bold text-text-900 ${error.includes('GitHub') ? 'font-github' : ''}`}
        >
          {error}
        </p>
      )}
    </form>
  );
}
