import { useId, useState } from 'react';
import {
  DEFAULT_BOTTLENECK_THRESHOLD,
  DEFAULT_STALE_AFTER_MINUTES,
  type SettingsError,
} from '@atalaya/contracts';
import { fieldClass } from '../../components/fieldClass';
import type { SettingsProps } from '../types';

interface FieldDef {
  name: 'staleAfterMinutes' | 'bottleneckThreshold';
  label: string;
  help: string;
  fallback: number;
}

const FIELDS: FieldDef[] = [
  {
    name: 'staleAfterMinutes',
    label: 'Minutos antes de volver a leer de Jira',
    help: 'Al abrir el mapa, una lectura más vieja que esto se vuelve a pedir a Jira.',
    fallback: DEFAULT_STALE_AFTER_MINUTES,
  },
  {
    name: 'bottleneckThreshold',
    label: 'Dependientes para marcar un cuello de botella',
    help: 'Se avisa cuando una historia o una persona bloquea a más historias que estas.',
    fallback: DEFAULT_BOTTLENECK_THRESHOLD,
  },
];

const asRecord = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};

function NumberField({
  def,
  value,
  error,
  onChange,
}: {
  def: FieldDef;
  value: unknown;
  error: SettingsError | undefined;
  onChange: (value: number | string) => void;
}) {
  const id = useId();
  // El texto se guarda aparte para poder borrar el número y escribir otro.
  const [text, setText] = useState(String(value ?? def.fallback));
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="block font-bold">
        {def.label}
      </label>
      <input
        id={id}
        type="number"
        inputMode="numeric"
        min={1}
        value={text}
        aria-invalid={error ? true : undefined}
        aria-describedby={`${id}-help`}
        onChange={(event) => {
          const next = event.target.value;
          setText(next);
          // Lo que no es un entero se entrega tal cual: el servicio lo rechaza junto al campo.
          onChange(/^\d+$/.test(next) ? Number(next) : next);
        }}
        className={`${fieldClass} w-32`}
      />
      <p id={`${id}-help`} className="text-sm text-text-600">
        {error ? error.message : def.help}
      </p>
    </div>
  );
}

/** Formulario de la configuración del mapa del sprint en `/repos/:id/settings`. */
export function SettingsForm({ settings, onChange, errors = [] }: SettingsProps) {
  const current = asRecord(settings);
  return (
    <div className="space-y-4">
      {FIELDS.map((def) => (
        <NumberField
          key={def.name}
          def={def}
          value={current[def.name]}
          error={errors.find((error) => error.path === def.name)}
          onChange={(value) => onChange({ ...current, [def.name]: value })}
        />
      ))}
    </div>
  );
}
