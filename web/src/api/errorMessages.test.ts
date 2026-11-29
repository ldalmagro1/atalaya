import { describe, expect, it } from 'vitest';
import { ApiRequestError } from './client';
import { describeApiError, formatResetTime } from './errorMessages';

describe('formatResetTime', () => {
  const now = new Date(2027, 0, 15, 8, 0);

  it('hoy: solo la hora local', () => {
    const reset = new Date(2027, 0, 15, 9, 30).toISOString();
    expect(formatResetTime(reset, now)).toBe('a las 09:30');
  });

  it('otro día: suma la fecha', () => {
    const reset = new Date(2027, 0, 16, 0, 5).toISOString();
    expect(formatResetTime(reset, now)).toBe('el 16 de enero a las 00:05');
  });

  it('un valor que no es fecha da null', () => {
    expect(formatResetTime('mañana', now)).toBeNull();
  });
});

describe('describeApiError', () => {
  it('con un resetAt ilegible usa el mensaje genérico', () => {
    const error = new ApiRequestError(
      { code: 'GITHUB_RATE_LIMIT', message: 'm', resetAt: 'x' },
      429,
    );
    expect(describeApiError(error)).toContain('Reintenta más tarde');
  });

  it('conserva el mensaje de un código desconocido', () => {
    const error = new ApiRequestError({ code: 'OTRO', message: 'detalle' }, 500);
    expect(describeApiError(error)).toBe('detalle');
  });

  it('no muestra detalles de un error que no es de la API', () => {
    expect(describeApiError(new Error('interno'))).toBe('Ocurrió un error inesperado.');
  });
});
