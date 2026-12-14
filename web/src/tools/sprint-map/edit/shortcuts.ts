import { useEffect, useRef } from 'react';
import type { Placed } from '../layout';

export type Arrow = 'ArrowUp' | 'ArrowDown' | 'ArrowLeft' | 'ArrowRight';

const ARROWS = new Set<string>(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);

/** La historia vecina en la dirección de la flecha; `null` si no hay ninguna hacia ese lado. */
export function neighbor(positions: Map<string, Placed>, key: string, arrow: Arrow): string | null {
  const from = positions.get(key);
  if (!from) return null;
  const vertical = arrow === 'ArrowUp' || arrow === 'ArrowDown';
  const sign = arrow === 'ArrowDown' || arrow === 'ArrowRight' ? 1 : -1;
  let best: { key: string; main: number; cross: number } | null = null;
  for (const [candidate, at] of positions) {
    const main = (vertical ? at.y - from.y : at.x - from.x) * sign;
    const cross = Math.abs(vertical ? at.x - from.x : at.y - from.y);
    // Arriba y abajo se mueven dentro de la columna; a los lados, a la columna contigua.
    if (main <= 0 || (vertical && cross !== 0)) continue;
    if (!best || main < best.main || (main === best.main && cross < best.cross)) {
      best = { key: candidate, main, cross };
    }
  }
  return best?.key ?? null;
}

export interface ShortcutActions {
  /** Teclas `1` a `9`: posición en la escala. `0`: quitar la estimación (`null`). */
  onPoints: (position: number | null) => void;
  onAssign: () => void;
  /** `true` si se pasó a otra historia; si no, la tecla sigue desplazando como siempre. */
  onArrow: (arrow: Arrow) => boolean;
}

/** Donde las teclas ya tienen un uso: escribir o elegir de una lista o un menú. */
const BUSY =
  'form, input, textarea, select, [contenteditable="true"], [role="listbox"], [role="menu"]';

/**
 * Arriba y abajo desplazan el panel cuando tiene de dónde y el foco está en su contenido. El botón
 * de cerrar, donde cae el foco al abrirlo, no cuenta.
 */
function scrollsPanel(target: EventTarget | null, key: string): boolean {
  if (key !== 'ArrowUp' && key !== 'ArrowDown') return false;
  if (!(target instanceof Element) || target.closest('[data-panel-close]')) return false;
  const panel = target.closest('[data-story-panel]');
  return panel !== null && panel.scrollHeight > panel.clientHeight;
}

/**
 * Atajos sobre la historia seleccionada. Con `actions` en `null` (no hay ninguna) no se escucha
 * nada, y nunca se capturan teclas de un campo de texto, con un diálogo abierto o con
 * modificadores.
 */
export function useShortcuts(actions: ShortcutActions | null): void {
  const ref = useRef(actions);
  ref.current = actions;
  const active = actions !== null;
  useEffect(() => {
    if (!active) return;
    const onKeyDown = (event: KeyboardEvent) => {
      const current = ref.current;
      if (!current || event.ctrlKey || event.metaKey || event.altKey || event.defaultPrevented) {
        return;
      }
      if (event.target instanceof Element && event.target.closest(BUSY)) return;
      if (document.querySelector('[aria-modal="true"]')) return;
      if (ARROWS.has(event.key)) {
        if (scrollsPanel(event.target, event.key)) return;
        if (current.onArrow(event.key as Arrow)) event.preventDefault();
        return;
      }
      if (event.repeat) return;
      if (/^[0-9]$/.test(event.key)) {
        event.preventDefault();
        current.onPoints(event.key === '0' ? null : Number(event.key));
      } else if (event.key === 'a' || event.key === 'A') {
        event.preventDefault();
        current.onAssign();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [active]);
}
