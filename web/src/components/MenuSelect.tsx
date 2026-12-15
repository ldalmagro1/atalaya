import { useEffect, useId, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { buttonClass } from './buttonClass';

export interface MenuOption {
  value: string;
  label: string;
}

/**
 * Lista desplegable con el estilo del desplegable de repositorios de la barra: botón sin relleno,
 * panel con borde y opciones redondeadas. Su ancho se ajusta a las opciones. Es un listbox:
 * flechas, Inicio, Fin, Enter y Escape; un click fuera o salir con Tab la cierra.
 */
export function MenuSelect({
  label,
  value,
  options,
  onChange,
  align = 'left',
  labelClassName = 'font-bold',
}: {
  label: string;
  value: string;
  options: MenuOption[];
  onChange: (value: string) => void;
  /** De qué borde del botón sale la lista; `right` para un control pegado al borde derecho. */
  align?: 'left' | 'right';
  labelClassName?: string;
}) {
  const [open, setOpen] = useState(false);
  const base = useId();
  const labelId = `${base}-label`;
  const buttonId = `${base}-button`;
  const listId = `${base}-list`;
  const containerRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLUListElement>(null);

  const selected = options.find((option) => option.value === value);

  // Al abrir, el foco entra a la opción elegida (o a la primera).
  useEffect(() => {
    if (!open) return;
    const items = listRef.current?.querySelectorAll<HTMLElement>('[role="option"]');
    const current = Array.from(items ?? []).find((item) => item.dataset.value === value);
    (current ?? items?.[0])?.focus();
  }, [open, value]);

  useEffect(() => {
    if (!open) return;
    const isOutside = (target: EventTarget | null) =>
      target instanceof Node && !containerRef.current?.contains(target);
    // En captura, para que Escape cierre solo la lista y no también un panel que esté abierto.
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      setOpen(false);
      buttonRef.current?.focus();
    };
    const onLeave = (event: Event) => {
      if (isOutside(event.target)) setOpen(false);
    };
    document.addEventListener('keydown', onKeyDown, true);
    document.addEventListener('pointerdown', onLeave);
    document.addEventListener('focusin', onLeave);
    return () => {
      document.removeEventListener('keydown', onKeyDown, true);
      document.removeEventListener('pointerdown', onLeave);
      document.removeEventListener('focusin', onLeave);
    };
  }, [open]);

  const choose = (next: string) => {
    setOpen(false);
    buttonRef.current?.focus();
    if (next !== value) onChange(next);
  };

  const onListKeyDown = (event: KeyboardEvent<HTMLUListElement>) => {
    const items = Array.from(
      listRef.current?.querySelectorAll<HTMLElement>('[role="option"]') ?? [],
    );
    const index = items.findIndex((item) => item === document.activeElement);
    const move = (to: number) => {
      event.preventDefault();
      items[(to + items.length) % items.length]?.focus();
    };
    if (event.key === 'ArrowDown') move(index + 1);
    else if (event.key === 'ArrowUp') move(index - 1);
    else if (event.key === 'Home') move(0);
    else if (event.key === 'End') move(items.length - 1);
  };

  const onButtonKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    event.preventDefault();
    setOpen(true);
  };

  return (
    <div className="flex items-center gap-1">
      <span id={labelId} className={labelClassName}>
        {label}
      </span>
      <div ref={containerRef} className="relative">
        <button
          ref={buttonRef}
          id={buttonId}
          type="button"
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-controls={listId}
          aria-labelledby={`${labelId} ${buttonId}`}
          onClick={() => setOpen((current) => !current)}
          onKeyDown={onButtonKeyDown}
          className={buttonClass('ghost', '', 'medium')}
        >
          <span>{selected?.label ?? value}</span> <span aria-hidden="true">▾</span>
        </button>
        <ul
          ref={listRef}
          id={listId}
          role="listbox"
          aria-labelledby={labelId}
          hidden={!open}
          onKeyDown={onListKeyDown}
          className={`absolute ${align === 'right' ? 'right-0' : 'left-0'} top-full z-40 mt-1 max-h-72 w-max min-w-full max-w-xs overflow-y-auto rounded-xl border border-background-300 bg-background-100 p-1 shadow-sm scrollbar-none`}
        >
          {options.map((option) => (
            <li
              key={option.value}
              role="option"
              tabIndex={-1}
              data-value={option.value}
              aria-selected={option.value === value}
              onClick={() => choose(option.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault();
                  choose(option.value);
                }
              }}
              className={`cursor-pointer whitespace-nowrap rounded-xl px-3 py-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 ${
                option.value === value
                  ? 'bg-background-200 font-bold text-text-900'
                  : 'text-text-800 hover:bg-background-200'
              }`}
            >
              {option.label}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
