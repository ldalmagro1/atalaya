import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { SettingsForm } from './SettingsForm';
import { sprintMap } from './index';

const settings = { bottleneckThreshold: 2, staleAfterMinutes: 5 };

describe('formulario de configuración', () => {
  it('se registra como el formulario de la herramienta', () => {
    expect(sprintMap.SettingsComponent).toBe(SettingsForm);
    expect(sprintMap.toolId).toBe('sprint_map');
  });

  it('muestra los valores guardados, o los por defecto si no hay', () => {
    const { unmount } = render(
      <SettingsForm repo={{} as never} settings={settings} onChange={vi.fn()} />,
    );
    const stale = screen.getByLabelText(
      'Minutos antes de volver a leer de Jira',
    ) as HTMLInputElement;
    expect(stale.value).toBe('5');
    unmount();
    render(<SettingsForm repo={{} as never} settings={{}} onChange={vi.fn()} />);
    expect(
      (screen.getByLabelText('Dependientes para marcar un cuello de botella') as HTMLInputElement)
        .value,
    ).toBe('2');
  });

  it('entrega los números y conserva el otro campo', async () => {
    const onChange = vi.fn();
    render(<SettingsForm repo={{} as never} settings={settings} onChange={onChange} />);
    const field = screen.getByLabelText('Minutos antes de volver a leer de Jira');
    await userEvent.clear(field);
    await userEvent.type(field, '12');
    expect(onChange).toHaveBeenLastCalledWith({ bottleneckThreshold: 2, staleAfterMinutes: 12 });
  });

  it('muestra junto al campo lo que rechazó el servicio', () => {
    render(
      <SettingsForm
        repo={{} as never}
        settings={{ staleAfterMinutes: 0 }}
        onChange={vi.fn()}
        errors={[{ path: 'staleAfterMinutes', message: 'Debe ser al menos 1.' }]}
      />,
    );
    const field = screen.getByLabelText('Minutos antes de volver a leer de Jira');
    expect(field.getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByText('Debe ser al menos 1.')).toBeTruthy();
  });
});
