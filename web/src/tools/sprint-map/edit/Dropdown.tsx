import { useEffect, useId, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { fieldClass } from '../../../components/fieldClass';

export interface DropdownOption {
  value: string;
  label: string;
  /** Texto secundario, junto al rótulo. */
  hint?: string | null;
}

const LIST_HEIGHT = 288;
const GAP = 4;

/** La lista va fija en la pantalla: así ni el diálogo ni el panel la recortan. */
function placeUnder(button: HTMLElement): CSSProperties {
  const rect = button.getBoundingClientRect();
  const below = window.innerHeight - rect.bottom - GAP * 2;
  const above = rect.top - GAP * 2;
  const upwards = below < Math.min(LIST_HEIGHT, above);
  return {
    left: rect.left,
    width: rect.width,
    maxHeight: Math.min(LIST_HEIGHT, upwards ? above : below),
    ...(upwards ? { bottom: window.innerHeight - rect.top + GAP } : { top: rect.bottom + GAP }),
  };
}

/**
 * Lista desplegable de los formularios de edición: un campo que abre un listbox propio, con
 * buscador si se pide. Flechas, Enter y Escape; un click fuera o salir con Tab la cierra.
 */
export function Dropdown({
  label,
  value,
  options,
  onChange,
  placeholder = 'Elegir…',
  searchable = false,
  customOption,
}: {
  label: string;
  value: string;
  options: DropdownOption[];
  onChange: (value: string) => void;
  placeholder?: string;
  searchable?: boolean;
  /** Con buscador: una opción armada con lo escrito, para lo que no está en la lista. */
  customOption?: (query: string) => DropdownOption | null;
}) {
  const [open, setOpen] = useState<CSSProperties | null>(null);
  const [query, setQuery] = useState('');
  const base = useId();
  const labelId = `${base}-label`;
  const buttonId = `${base}-button`;
  const listId = `${base}-list`;
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);

  const text = query.trim().toLowerCase();
  const found = options.filter((option) =>
    `${option.label} ${option.hint ?? ''}`.toLowerCase().includes(text),
  );
  const custom = text && customOption ? customOption(query) : null;
  const shown =
    custom && !found.some((option) => option.value === custom.value) ? [...found, custom] : found;
  const selected = options.find((option) => option.value === value);

  const items = () =>
    Array.from(panel.current?.querySelectorAll<HTMLElement>('[role="option"]') ?? []);

  const show = () => {
    if (!button.current) return;
    setQuery('');
    setOpen(placeUnder(button.current));
  };
  const close = () => setOpen(null);
  const isOpen = open !== null;

  // Al abrir, el foco va al buscador o a la opción elegida.
  useEffect(() => {
    if (!isOpen) return;
    const search = panel.current?.querySelector<HTMLElement>('input');
    const current = items().find((item) => item.getAttribute('aria-selected') === 'true');
    (search ?? current ?? items()[0])?.focus();
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const isOutside = (target: EventTarget | null) =>
      target instanceof Node && !root.current?.contains(target);
    // En captura, para que Escape cierre solo la lista y no también el diálogo.
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      close();
      button.current?.focus();
    };
    const onLeave = (event: Event) => {
      if (isOutside(event.target)) close();
    };
    // Si se desplaza lo de atrás, la lista quedaría lejos de su campo.
    const onScroll = (event: Event) => {
      if (!(event.target instanceof Node) || !panel.current?.contains(event.target)) close();
    };
    document.addEventListener('keydown', onKeyDown, true);
    document.addEventListener('pointerdown', onLeave);
    document.addEventListener('focusin', onLeave);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', close);
    return () => {
      document.removeEventListener('keydown', onKeyDown, true);
      document.removeEventListener('pointerdown', onLeave);
      document.removeEventListener('focusin', onLeave);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', close);
    };
  }, [isOpen]);

  const choose = (next: string) => {
    close();
    button.current?.focus();
    if (next !== value) onChange(next);
  };

  const onPanelKeyDown = (event: KeyboardEvent) => {
    const list = items();
    const index = list.findIndex((item) => item === document.activeElement);
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const step = event.key === 'ArrowDown' ? 1 : -1;
      const next = index < 0 ? (step > 0 ? 0 : list.length - 1) : index + step;
      list[(next + list.length) % list.length]?.focus();
    } else if (event.key === 'Enter') {
      // Desde el buscador elige la primera; nunca envía el formulario.
      event.preventDefault();
      const chosen = shown[Math.max(index, 0)];
      if (chosen) choose(chosen.value);
    }
  };

  return (
    <div ref={root} className="space-y-1">
      <span id={labelId} className="block font-bold">
        {label}
      </span>
      <button
        ref={button}
        id={buttonId}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-labelledby={`${labelId} ${buttonId}`}
        onClick={() => (isOpen ? close() : show())}
        onKeyDown={(event) => {
          if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
          event.preventDefault();
          show();
        }}
        className={`${fieldClass} flex w-full items-center justify-between gap-2 text-left`}
      >
        <span className={`truncate ${selected || value ? '' : 'text-text-600'}`}>
          {selected?.label ?? (value || placeholder)}
          {selected?.hint && <span className="text-text-600"> · {selected.hint}</span>}
        </span>
        <span aria-hidden="true" className="text-text-600">
          ▾
        </span>
      </button>
      {open && (
        <div
          ref={panel}
          style={open}
          onKeyDown={onPanelKeyDown}
          className="fixed z-50 flex flex-col gap-1 rounded-xl border border-background-300 bg-background-50 p-1 shadow-sm"
        >
          {searchable && (
            <input
              type="text"
              aria-label={`Buscar en ${label}`}
              aria-controls={listId}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Buscar…"
              className={`${fieldClass} w-full`}
            />
          )}
          <ul
            id={listId}
            role="listbox"
            aria-labelledby={labelId}
            className="min-h-0 overflow-y-auto scrollbar-none"
          >
            {shown.map((option) => (
              <li
                key={option.value}
                role="option"
                tabIndex={-1}
                aria-selected={option.value === value}
                title={option.hint ?? undefined}
                onClick={() => choose(option.value)}
                onKeyDown={(event) => {
                  if (event.key !== ' ') return;
                  event.preventDefault();
                  choose(option.value);
                }}
                className={`flex cursor-pointer gap-2 rounded-xl px-3 py-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 ${
                  option.value === value
                    ? 'bg-background-200 font-bold text-text-900'
                    : 'text-text-800 hover:bg-background-200'
                }`}
              >
                <span className={option.hint ? 'whitespace-nowrap' : 'truncate'}>
                  {option.label}
                </span>
                {option.hint && <span className="truncate text-text-600">{option.hint}</span>}
              </li>
            ))}
          </ul>
          {shown.length === 0 && <p className="px-3 py-1.5 text-text-600">Ninguna coincide.</p>}
        </div>
      )}
    </div>
  );
}
