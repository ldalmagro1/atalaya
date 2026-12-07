/** Interruptor de encendido y apagado, con su rótulo a la derecha. */
export function Switch({
  label,
  checked,
  onChange,
  disabled = false,
}: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className="inline-flex items-center gap-2 rounded-xl text-text-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 disabled:cursor-not-allowed disabled:opacity-50"
    >
      <span
        aria-hidden="true"
        className={`flex h-6 w-11 shrink-0 items-center rounded-full border px-0.5 ${
          checked ? 'justify-end border-primary-500 bg-primary-500' : 'border-text-600'
        }`}
      >
        {/* Sobre el primario la perilla es oscura en ambos temas, como el texto del botón. */}
        <span
          className={`h-4 w-4 rounded-full ${checked ? 'bg-[rgb(12,13,13)]' : 'bg-text-600'}`}
        />
      </span>
      {label}
    </button>
  );
}
