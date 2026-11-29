import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { apiError, fakeGateway, jsonResponse } from '../test-gateway';
import { GitHubAccessCheck } from './GitHubAccessCheck';

afterEach(() => vi.unstubAllGlobals());

const ROUTE = 'POST /api/repos/7/github/check';

const result = {
  ok: false,
  repoFound: true,
  canReadPulls: false,
  canReadContents: true,
  canWritePulls: 'unverified',
  defaultBranch: 'main',
  message: 'Falta el permiso para leer pull requests.',
};

async function check(onChecked?: () => void) {
  render(<GitHubAccessCheck repoId={7} onChecked={onChecked} />);
  await userEvent.click(screen.getByRole('button', { name: 'Verificar acceso a GitHub' }));
}

const rows = () => screen.getAllByRole('listitem').map((item) => item.textContent);

describe('GitHubAccessCheck', () => {
  it('muestra cada permiso y el de escritura como no verificado', async () => {
    const fetchMock = fakeGateway({ [ROUTE]: () => jsonResponse(result) });
    const onChecked = vi.fn();
    await check(onChecked);
    expect(await screen.findByText(result.message)).toBeTruthy();
    expect(rows()).toEqual([
      'Repositorio encontradoSí',
      'Leer pull requestsNo',
      'Leer el contenidoSí',
      expect.stringContaining('Comentar pull requestsNo verificado'),
    ]);
    expect(screen.getByText(/sin escribir en GitHub/)).toBeTruthy();
    expect(onChecked).toHaveBeenCalledWith(result);
    // Sin body no se declara `content-type`.
    const init = fetchMock.mock.calls[0]?.[1];
    expect(init?.body).toBeUndefined();
    expect(init?.headers).toEqual({ accept: 'application/json' });
  });

  it.each([
    [502, 'GITHUB_AUTH', 'GitHub rechazó el token'],
    [404, 'REPO_NOT_FOUND_OR_NO_ACCESS', 'no existe en GitHub o el token no tiene acceso'],
    [429, 'GITHUB_RATE_LIMIT', 'límite de uso. Reintenta más tarde.'],
    [502, 'GITHUB_UNAVAILABLE', 'No se pudo conectar con GitHub'],
    [503, 'GITHUB_NOT_CONFIGURED', 'Falta configurar el token de GitHub en el `.env`.'],
  ])('traduce %i %s', async (status, code, text) => {
    fakeGateway({ [ROUTE]: () => apiError(status, code) });
    const onChecked = vi.fn();
    await check(onChecked);
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain(text);
    expect(alert.textContent).not.toContain('mensaje del gateway');
    expect(onChecked).not.toHaveBeenCalled();
  });

  it('muestra la hora de reinicio del límite de uso', async () => {
    fakeGateway({
      [ROUTE]: () => apiError(429, 'GITHUB_RATE_LIMIT', { resetAt: '2027-01-15T08:00:00.000Z' }),
    });
    await check();
    expect((await screen.findByRole('alert')).textContent).toMatch(
      /Se reinicia el 15 de enero a las \d{2}:\d{2}/,
    );
  });
});
