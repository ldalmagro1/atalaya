import { useState } from 'react';
import type { FormEvent } from 'react';
import { MAX_REPO_CONTEXT_CHARS, MAX_REPO_DESCRIPTION_CHARS, type Repo } from '@atalaya/contracts';
import { api } from '../api/client';
import { describeApiError } from '../api/errorMessages';
import { Button } from './Button';
import { ErrorBox } from './ErrorBox';
import { SettingsSection } from './SettingsSection';
import { Spinner } from './Spinner';
import { fieldClass } from './fieldClass';

const FIELDS = {
  description: {
    title: 'Descripción del repositorio',
    help: 'Se muestra en la página del repositorio solo si no tiene un README.md. Admite Markdown.',
    saved: 'Descripción guardada.',
    max: MAX_REPO_DESCRIPTION_CHARS,
    rows: 3,
  },
  context: {
    title: 'Contexto del repositorio',
    help: 'Arquitectura, convenciones y reglas que las herramientas con IA tienen que conocer. Se escribe en Markdown.',
    saved: 'Contexto guardado.',
    max: MAX_REPO_CONTEXT_CHARS,
    rows: 7,
  },
} as const;

type Result = { status: 'saved' } | { status: 'failed'; message: string } | null;

/** Un texto de la configuración del repositorio, con su propio botón de guardar. */
export function RepoTextSettings({
  repo,
  field,
  onSaved,
}: {
  repo: Repo;
  field: keyof typeof FIELDS;
  onSaved: () => void;
}) {
  const { title, help, saved: savedMessage, max, rows } = FIELDS[field];
  const [saved, setSaved] = useState(repo.config[field] ?? '');
  const [value, setValue] = useState(saved);
  const [result, setResult] = useState<Result>(null);
  const [saving, setSaving] = useState(false);

  const save = async (event: FormEvent) => {
    event.preventDefault();
    setResult(null);
    setSaving(true);
    try {
      // La ruta reemplaza la config entera: se relee para no pisar lo guardado entretanto.
      const { config } = await api.repo(repo.id);
      await api.saveRepoConfig(repo.id, { ...config, [field]: value });
      setSaved(value);
      setResult({ status: 'saved' });
      onSaved();
    } catch (reason) {
      setResult({ status: 'failed', message: describeApiError(reason) });
    } finally {
      setSaving(false);
    }
  };

  return (
    <SettingsSection title={title}>
      <p className="text-text-600">{help}</p>
      <form onSubmit={save} className="space-y-3">
        <textarea
          aria-label={title}
          value={value}
          onChange={(event) => {
            setValue(event.target.value);
            setResult(null);
          }}
          readOnly={saving}
          rows={rows}
          maxLength={max}
          className={`${fieldClass} block w-full resize-y`}
        />
        {result?.status === 'failed' && (
          <ErrorBox title="No se pudo guardar">{result.message}</ErrorBox>
        )}
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" disabled={saving || value === saved}>
            Guardar
          </Button>
          {saving && <Spinner label="Guardando…" />}
          {result?.status === 'saved' && (
            <p role="status" className="text-text-800">
              {savedMessage}
            </p>
          )}
          <span className="ml-auto text-sm text-text-600">
            {value.length} de {max} caracteres
          </span>
        </div>
      </form>
    </SettingsSection>
  );
}
