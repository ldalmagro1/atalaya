import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { SettingsForm } from './SettingsForm';
import { traceMatrix } from './index';

const repo = {} as never;

describe('formulario de configuración de la matriz', () => {
  it('se registra como el formulario de la herramienta', () => {
    expect(traceMatrix.SettingsComponent).toBe(SettingsForm);
    expect(traceMatrix.toolId).toBe('trace_matrix');
  });

  it('muestra los valores guardados, o los por defecto si no hay', () => {
    const { unmount } = render(
      <SettingsForm
        repo={repo}
        settings={{ baseBranch: 'develop', ignoreBranches: ['dependabot/**'] }}
        onChange={vi.fn()}
      />,
    );
    expect((screen.getByLabelText('Rama base') as HTMLInputElement).value).toBe('develop');
    expect((screen.getByLabelText('Ramas ignoradas') as HTMLTextAreaElement).value).toBe(
      'dependabot/**',
    );
    unmount();
    render(<SettingsForm repo={repo} settings="no es un objeto" onChange={vi.fn()} />);
    expect((screen.getByLabelText('Rama base') as HTMLInputElement).value).toBe('');
    expect((screen.getByLabelText('Patrones propios') as HTMLTextAreaElement).value).toMatch(
      /test/,
    );
  });

  it('entrega la rama base y vacía la rama para usar la principal', async () => {
    const onChange = vi.fn();
    render(<SettingsForm repo={repo} settings={{ baseBranch: 'x' }} onChange={onChange} />);
    const field = screen.getByLabelText('Rama base');
    await userEvent.clear(field);
    expect(onChange).toHaveBeenLastCalledWith({ baseBranch: null });
    await userEvent.type(field, 'main');
    expect(onChange).toHaveBeenLastCalledWith({ baseBranch: 'main' });
  });

  it('entrega un patrón por línea y descarta las líneas vacías', async () => {
    const onChange = vi.fn();
    render(<SettingsForm repo={repo} settings={{ baseBranch: 'main' }} onChange={onChange} />);
    const ignored = screen.getByLabelText('Ramas ignoradas');
    await userEvent.type(ignored, 'fix-*{Enter}{Enter}bot/**');
    expect(onChange).toHaveBeenLastCalledWith({
      baseBranch: 'main',
      ignoreBranches: ['fix-*', 'bot/**'],
    });
  });

  it('muestra junto a cada campo lo que rechazó el servicio', () => {
    render(
      <SettingsForm
        repo={repo}
        settings={{}}
        onChange={vi.fn()}
        errors={[
          { path: 'baseBranch', message: 'Rama inválida.' },
          { path: 'testGlobs.0', message: 'Patrón inválido.' },
        ]}
      />,
    );
    expect(screen.getByLabelText('Rama base').getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByText('Rama inválida.')).toBeTruthy();
    expect(screen.getByText('Patrón inválido.')).toBeTruthy();
  });
});
