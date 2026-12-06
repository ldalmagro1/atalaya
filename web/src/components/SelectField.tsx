import { useId } from 'react';
import { fieldClass } from './fieldClass';

export interface SelectOption {
  value: string;
  label: string;
}

/**
 * Lista desplegable con su rótulo. Un valor guardado que ya no está entre las opciones se
 * conserva y se avisa, para no cambiarlo sin que se note.
 */
export function SelectField({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: SelectOption[];
  onChange: (value: string) => void;
}) {
  const id = useId();
  const missing = !options.some((option) => option.value === value);
  const all = missing ? [...options, { value, label: `${value} (no figura en Jira)` }] : options;
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="block font-bold">
        {label}
      </label>
      <select
        id={id}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        // La lista que despliega el navegador sigue el tema.
        className={`${fieldClass} block w-full [color-scheme:light] dark:[color-scheme:dark]`}
      >
        {all.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </div>
  );
}
