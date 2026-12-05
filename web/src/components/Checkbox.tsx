import type { InputHTMLAttributes } from 'react';

/**
 * Casilla en tinta sobre el fondo de la página, con el tilde solo si está marcada. Los tokens se
 * invierten solos en el tema oscuro.
 */
export function Checkbox(props: Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'className'>) {
  return (
    <span className="relative inline-flex h-4 w-4 shrink-0">
      <input
        {...props}
        type="checkbox"
        className="peer h-4 w-4 cursor-pointer appearance-none rounded border border-text-950 bg-background-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 focus-visible:ring-offset-2 focus-visible:ring-offset-background-50 disabled:cursor-not-allowed disabled:opacity-50"
      />
      <svg
        aria-hidden="true"
        viewBox="0 0 16 16"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="pointer-events-none absolute inset-0 hidden text-text-950 peer-checked:block peer-disabled:opacity-50"
      >
        <path d="M3.5 8.5l3 3 6-7" />
      </svg>
    </span>
  );
}
