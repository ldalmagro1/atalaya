import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { MenuSelect } from './MenuSelect';

const options = [
  { value: 'a', label: 'Primera' },
  { value: 'b', label: 'Segunda' },
  { value: 'c', label: 'Tercera' },
];

const setup = (value = 'a') => {
  const onChange = vi.fn();
  render(
    <>
      <MenuSelect label="Orden" value={value} options={options} onChange={onChange} />
      <button type="button">Otro botón</button>
    </>,
  );
  return { onChange, user: userEvent.setup() };
};
const trigger = () => screen.getByRole('button', { name: /^Orden/ });

describe('MenuSelect', () => {
  it('muestra la opción elegida y abre la lista al hacer click', async () => {
    const { user } = setup('b');
    expect(trigger().textContent).toContain('Segunda');
    expect(trigger().getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('option')).toBeNull();
    await user.click(trigger());
    expect(trigger().getAttribute('aria-expanded')).toBe('true');
    expect(screen.getAllByRole('option')).toHaveLength(3);
    expect(screen.getByRole('option', { name: 'Segunda' }).getAttribute('aria-selected')).toBe(
      'true',
    );
    // El foco entra a la opción elegida.
    expect(document.activeElement).toBe(screen.getByRole('option', { name: 'Segunda' }));
  });

  it('elegir una opción avisa, cierra y devuelve el foco al botón', async () => {
    const { user, onChange } = setup();
    await user.click(trigger());
    await user.click(screen.getByRole('option', { name: 'Tercera' }));
    expect(onChange).toHaveBeenCalledWith('c');
    expect(screen.queryByRole('option')).toBeNull();
    expect(document.activeElement).toBe(trigger());
  });

  it('elegir la opción que ya estaba no avisa', async () => {
    const { user, onChange } = setup();
    await user.click(trigger());
    await user.click(screen.getByRole('option', { name: 'Primera' }));
    expect(onChange).not.toHaveBeenCalled();
  });

  it('se maneja con el teclado: flechas, Enter y Escape', async () => {
    const { user, onChange } = setup();
    trigger().focus();
    await user.keyboard('{ArrowDown}');
    expect(document.activeElement).toBe(screen.getByRole('option', { name: 'Primera' }));
    await user.keyboard('{ArrowDown}{ArrowDown}{ArrowDown}');
    // Da la vuelta al llegar al final.
    expect(document.activeElement).toBe(screen.getByRole('option', { name: 'Primera' }));
    await user.keyboard('{End}{Enter}');
    expect(onChange).toHaveBeenCalledWith('c');

    await user.keyboard('{ArrowUp}');
    expect(screen.getAllByRole('option')).toHaveLength(3);
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('option')).toBeNull();
    expect(document.activeElement).toBe(trigger());
  });

  it('Escape no llega a quien escucha en el documento', async () => {
    const { user } = setup();
    const outside = vi.fn();
    document.addEventListener('keydown', outside);
    await user.click(trigger());
    await user.keyboard('{Escape}');
    expect(outside).not.toHaveBeenCalled();
    document.removeEventListener('keydown', outside);
  });

  it('un click fuera, o salir con Tab, la cierra', async () => {
    const { user } = setup();
    await user.click(trigger());
    await user.click(screen.getByRole('button', { name: 'Otro botón' }));
    expect(screen.queryByRole('option')).toBeNull();

    await user.click(trigger());
    // Shift+Tab vuelve al botón del propio desplegable: sigue abierto.
    await user.tab({ shift: true });
    expect(screen.getAllByRole('option')).toHaveLength(3);
    // Tab hacia adelante sale del desplegable y lo cierra.
    await user.tab();
    await user.tab();
    expect(screen.queryByRole('option')).toBeNull();
  });
});
