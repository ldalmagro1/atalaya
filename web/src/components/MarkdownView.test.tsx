import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { MarkdownView } from './MarkdownView';

const TASKS = '- [x] hecha\n- [ ] pendiente';

describe('MarkdownView: listas', () => {
  it('una lista común lleva viñetas y sus elementos no son de tareas', () => {
    const { container } = render(<MarkdownView taskCheckboxes>{'- uno\n- dos'}</MarkdownView>);
    expect(container.querySelector('ul')!.className).toContain('list-disc');
    expect(container.querySelectorAll('li')).toHaveLength(2);
    expect(container.querySelector('input')).toBeNull();
    expect(container.querySelector('li')!.className).toBe('');
  });

  it('por defecto una lista de tareas conserva su aspecto de siempre (texto de PR o de archivo)', () => {
    const { container } = render(<MarkdownView>{TASKS}</MarkdownView>);
    // Sin la opción, con viñetas y con la casilla nativa de GFM, sin etiqueta propia.
    expect(container.querySelector('ul')!.className).toContain('list-disc');
    expect(container.querySelector('li')!.className).not.toContain('flex');
    const boxes = Array.from(
      container.querySelectorAll<HTMLInputElement>('input[type="checkbox"]'),
    );
    expect(boxes).toHaveLength(2);
    expect(boxes.some((box) => box.hasAttribute('aria-label'))).toBe(false);
    expect(container.querySelector('input')!.className).toBe('');
  });

  it('con `taskCheckboxes` lleva casillas de solo lectura, sin viñetas y con su estado dicho', () => {
    const { container } = render(<MarkdownView taskCheckboxes>{TASKS}</MarkdownView>);
    expect(container.querySelector('ul')!.className).toContain('list-none');
    const boxes = Array.from(
      container.querySelectorAll<HTMLInputElement>('input[type="checkbox"]'),
    );
    expect(boxes.map((box) => box.checked)).toEqual([true, false]);
    expect(boxes.every((box) => box.disabled)).toBe(true);
    expect(boxes.map((box) => box.getAttribute('aria-label'))).toEqual(['Marcada', 'Sin marcar']);
    expect(container.querySelector('li')!.className).toContain('flex');
  });

  it('un input que no es una casilla no se dibuja', () => {
    const { container } = render(
      <MarkdownView taskCheckboxes>{'<input type="text"> texto'}</MarkdownView>,
    );
    expect(container.querySelector('input')).toBeNull();
  });
});
