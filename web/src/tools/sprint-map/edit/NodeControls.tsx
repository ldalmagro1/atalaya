import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { NODE_HEIGHT, NODE_WIDTH } from '../layout';
import type { Editing } from './useEditing';

const control =
  'flex items-center justify-center rounded-xl border border-background-300 bg-background-50 text-sm text-text-900 hover:bg-background-200 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500';

const item =
  'block w-full rounded-xl px-3 py-1 text-left text-sm hover:bg-background-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500';

function Item({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" role="menuitem" className={item} onClick={onClick}>
      {label}
    </button>
  );
}

/**
 * Sobre cada nodo: el menú de acciones y el punto desde el que se arrastra para marcar que bloquea
 * a otra. Van fuera del botón del nodo, que no puede contener otros botones.
 */
export function NodeControls({
  storyKey,
  x,
  y,
  editing,
  onDragStart,
}: {
  storyKey: string;
  x: number;
  y: number;
  editing: Editing;
  onDragStart: (key: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    root.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
    const onPointerDown = (event: MouseEvent) => {
      if (!(event.target instanceof Node) || !root.current?.contains(event.target)) setOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, [open]);

  const run = (action: () => void) => () => {
    setOpen(false);
    action();
  };
  const move = (destination: 'next' | 'backlog') =>
    run(() => void editing.propose({ type: 'move', key: storyKey, destination }));
  const startDrag = (event: PointerEvent<HTMLButtonElement>) => {
    event.preventDefault();
    // Sin soltar la captura, en pantallas táctiles el nodo de destino no recibe el `pointerup`.
    event.currentTarget.releasePointerCapture?.(event.pointerId);
    onDragStart(storyKey);
  };

  return (
    <div ref={root} data-keep-detail>
      <button
        type="button"
        aria-label={`Acciones de ${storyKey}`}
        title="Acciones"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        style={{ left: x + NODE_WIDTH - 30, top: y + 4, width: 24, height: 20 }}
        className={`absolute ${control}`}
      >
        ⋯
      </button>
      <button
        type="button"
        aria-label={`Conectar ${storyKey} con otra historia`}
        title="Arrastrar hasta la historia que bloquea"
        onPointerDown={startDrag}
        // Con el teclado no se arrastra: se abre el formulario.
        onClick={(event) => {
          if (event.detail === 0) editing.openForm({ kind: 'block', key: storyKey });
        }}
        style={{ left: x + NODE_WIDTH - 8, top: y + NODE_HEIGHT / 2 - 8, width: 16, height: 16 }}
        className={`absolute cursor-crosshair touch-none opacity-40 hover:opacity-100 ${control}`}
      >
        •
      </button>
      {open && (
        <div
          role="menu"
          aria-label={`Acciones de ${storyKey}`}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              event.stopPropagation();
              setOpen(false);
            }
          }}
          style={{ left: x + NODE_WIDTH - 30, top: y + 28 }}
          className="absolute z-10 w-56 rounded-xl border border-background-300 bg-background-50 p-1 shadow-sm"
        >
          <Item
            label="Agregar bloqueo…"
            onClick={run(() => editing.openForm({ kind: 'block', key: storyKey }))}
          />
          {editing.own(storyKey) && (
            <>
              <Item
                label="Asignar responsable…"
                onClick={run(() => editing.openForm({ kind: 'assign', key: storyKey }))}
              />
              <Item label="Mover al sprint siguiente" onClick={move('next')} />
              <Item label="Mover al backlog" onClick={move('backlog')} />
            </>
          )}
        </div>
      )}
    </div>
  );
}
