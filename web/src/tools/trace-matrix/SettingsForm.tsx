import { useId, useState } from 'react';
import { DEFAULT_TRACE_TEST_GLOBS, type SettingsError } from '@atalaya/contracts';
import { fieldClass } from '../../components/fieldClass';
import type { SettingsProps } from '../types';

const asRecord = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};

/** Un patrón por línea; las líneas vacías se descartan. */
const toLines = (text: string) =>
  text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);

function ListField({
  label,
  help,
  value,
  fallback,
  error,
  onChange,
  rows = 4,
}: {
  label: string;
  help: string;
  value: unknown;
  fallback: readonly string[];
  error: SettingsError | undefined;
  onChange: (value: string[]) => void;
  rows?: number;
}) {
  const id = useId();
  // El texto se guarda aparte para poder escribir líneas incompletas.
  const [text, setText] = useState((Array.isArray(value) ? value : fallback).join('\n'));
  return (
    <div className="mt-2 flex flex-col gap-1">
      <label htmlFor={id} className="block text-sm font-bold">
        {label}
      </label>
      <textarea
        id={id}
        rows={rows}
        value={text}
        aria-invalid={error ? true : undefined}
        aria-describedby={`${id}-help`}
        onChange={(event) => {
          setText(event.target.value);
          onChange(toLines(event.target.value));
        }}
        className={`${fieldClass} max-w-lg resize-y font-mono text-sm`}
      />
      <p id={`${id}-help`} className="text-sm text-text-600">
        {error ? error.message : help}
      </p>
    </div>
  );
}

/** Formulario de la configuración de la matriz de trazabilidad en `/repos/:id/settings`. */
export function SettingsForm({ settings, onChange, errors = [] }: SettingsProps) {
  const current = asRecord(settings);
  const baseId = useId();
  const errorAt = (path: string) => errors.find((error) => error.path.split('.')[0] === path);
  const baseError = errorAt('baseBranch');
  const [base, setBase] = useState(
    typeof current.baseBranch === 'string' ? current.baseBranch : '',
  );
  const set = (change: Record<string, unknown>) => onChange({ ...current, ...change });

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-1">
        <label htmlFor={baseId} className="block font-bold">
          Rama base
        </label>
        <input
          id={baseId}
          type="text"
          placeholder="main"
          value={base}
          aria-invalid={baseError ? true : undefined}
          aria-describedby={`${baseId}-help`}
          onChange={(event) => {
            setBase(event.target.value);
            // Vacío usa la rama principal del repositorio.
            set({ baseBranch: event.target.value.trim() === '' ? null : event.target.value });
          }}
          className={`${fieldClass} w-64 max-w-full`}
        />
        <p id={`${baseId}-help`} className="text-sm text-text-600">
          {baseError
            ? baseError.message
            : 'Vacío usa la rama principal del repositorio. Un commit o PR cuenta como implementación al llegar a esta rama.'}
        </p>
      </div>

      <div className="flex flex-col gap-1">
        <span className="block font-bold">Archivos de prueba</span>
        <p className="text-sm text-text-600">
          Se detectan solos: archivos .test y .spec, test_*.py, *_test.py y carpetas tests. Se
          buscan claves en los nombres de suites y casos, comentarios y etiquetas; ninguna prueba se
          ejecuta.
        </p>
        <details className="mt-1">
          <summary className="cursor-pointer text-sm font-bold text-accent-600 hover:text-accent-700">
            Personalizar patrones
          </summary>
          <ListField
            label="Patrones propios"
            help="Un patrón por línea. Reemplazan la detección automática."
            value={current.testGlobs}
            fallback={DEFAULT_TRACE_TEST_GLOBS}
            error={errorAt('testGlobs')}
            onChange={(testGlobs) => set({ testGlobs })}
          />
        </details>
      </div>

      <div className="flex flex-col gap-1">
        <span className="block font-bold">Ramas ignoradas</span>
        <details className="mt-1">
          <summary className="cursor-pointer text-sm font-bold text-accent-600 hover:text-accent-700">
            Elegir ramas que no se recorren
          </summary>
          <ListField
            label="Ramas ignoradas"
            help="Una por línea; admite patrones como dependabot/**. Sus pull requests no se muestran como código sin User Story."
            value={current.ignoreBranches}
            fallback={[]}
            error={errorAt('ignoreBranches')}
            onChange={(ignoreBranches) => set({ ignoreBranches })}
            rows={3}
          />
        </details>
      </div>
    </div>
  );
}
