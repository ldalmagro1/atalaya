import { useId, useState } from 'react';
import {
  DEFAULT_BOTTLENECK_THRESHOLD,
  DEFAULT_POINTS_SCALE,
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

/** «1, 2, 3» como lista; lo que no son números se entrega tal cual, para que se rechace. */
function parseScale(text: string): number[] | string {
  const parts = text.split(',').map((part) => part.trim());
  const values = parts.map(Number);
  return parts.every((part) => part !== '') && values.every(Number.isFinite) ? values : text;
}

function ScaleField({
  value,
  error,
  onChange,
}: {
  value: unknown;
  error: SettingsError | undefined;
  onChange: (value: number[] | string) => void;
}) {
  const id = useId();
  const [text, setText] = useState(
    Array.isArray(value) ? value.join(', ') : String(value ?? DEFAULT_POINTS_SCALE.join(', ')),
  );
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="block font-bold">
        Escala de puntos de los atajos
      </label>
      <input
        id={id}
        type="text"
        value={text}
        aria-invalid={error ? true : undefined}
        aria-describedby={`${id}-help`}
        onChange={(event) => {
          setText(event.target.value);
          onChange(parseScale(event.target.value));
        }}
        className={`${fieldClass} w-64 max-w-full`}
      />
      <p id={`${id}-help`} className="text-sm text-text-600">
        {error
          ? error.message
          : 'Hasta 9 valores separados por comas: en el mapa, la tecla 1 pone el primero, la 2 el segundo, y así; la 0 quita la estimación.'}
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
      <ScaleField
        value={current.pointsScale}
        error={errors.find((error) => error.path.startsWith('pointsScale'))}
        onChange={(pointsScale) => onChange({ ...current, pointsScale })}
      />
    </div>
  );
}
