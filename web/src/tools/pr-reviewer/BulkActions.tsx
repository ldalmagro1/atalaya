import type { FindingStatus } from '@atalaya/contracts';
import { buttonClass } from '../../components/buttonClass';

/** Aceptar o descartar de una vez un conjunto de hallazgos. */
export function BulkActions({
  accept,
  discard,
  section,
  disabled,
  onChange,
}: {
  accept: string;
  /** Sin él no se ofrece descartar de una vez. */
  discard?: string;
  /** El nombre de la sección: sus botones son más chicos; los generales van en negrita. */
  section?: string;
  disabled: boolean;
  onChange: (status: FindingStatus) => void;
}) {
  const actions = [
    { label: accept, status: 'accepted' as const },
    ...(discard ? [{ label: discard, status: 'discarded' as const }] : []),
  ];
  // Mismo ancho en los generales y en los de cada sección: quedan en columnas.
  const className = section
    ? buttonClass('secondary', 'w-40', 'small')
    : buttonClass('secondary', 'w-40 font-bold');
  return actions.map(({ label, status }) => (
    <button
      key={status}
      type="button"
      className={className}
      // Distingue a un lector de pantalla estos botones de los de cada hallazgo.
      aria-label={section ? `${label}: ${section}` : undefined}
      disabled={disabled}
      onClick={() => onChange(status)}
    >
      {label}
    </button>
  ));
}
