import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { MarkdownView } from './MarkdownView';

describe('MarkdownView: listas', () => {
  it('una lista común lleva viñetas y sus elementos no son de tareas', () => {
    const { container } = render(<MarkdownView>{'- uno\n- dos'}</MarkdownView>);
    const list = container.querySelector('ul')!;
    expect(list.className).toContain('list-disc');
    expect(container.querySelectorAll('li')).toHaveLength(2);
    expect(container.querySelector('input')).toBeNull();
    expect(container.querySelector('li')!.className).toBe('');
  });

  it('una lista de tareas lleva casillas de solo lectura y sin viñetas', () => {
    const { container } = render(<MarkdownView>{'- [x] hecha\n- [ ] pendiente'}</MarkdownView>);
    expect(container.querySelector('ul')!.className).toContain('list-none');
    const boxes = Array.from(
      container.querySelectorAll<HTMLInputElement>('input[type="checkbox"]'),
    );
    expect(boxes.map((box) => box.checked)).toEqual([true, false]);
    expect(boxes.every((box) => box.disabled)).toBe(true);
    expect(container.querySelector('li')!.className).toContain('flex');
  });

  it('un input que no es una casilla no se dibuja', () => {
    const { container } = render(<MarkdownView>{'<input type="text"> texto'}</MarkdownView>);
    expect(container.querySelector('input')).toBeNull();
  });
});
