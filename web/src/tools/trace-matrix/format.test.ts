import { describe, expect, it } from 'vitest';
import { coverageDelta, formatScanTime, warningText } from './format';

describe('formatos de la matriz', () => {
  it('formatScanTime dice «hoy» para el mismo día y la fecha para otro', () => {
    const now = new Date(2026, 11, 15, 12, 0).getTime();
    expect(formatScanTime(new Date(2026, 11, 15, 10, 42).toISOString(), now)).toMatch(/^hoy, /);
    expect(formatScanTime(new Date(2026, 10, 4, 10, 42).toISOString(), now)).toMatch(/2026, /);
    expect(formatScanTime('no es una fecha')).toBe('no es una fecha');
  });

  it('coverageDelta compara con el escaneo anterior', () => {
    expect(coverageDelta(null, 10)).toBeNull();
    expect(coverageDelta(10, null)).toBeNull();
    expect(coverageDelta(40, 40)).toBe('Sin cambios desde el escaneo anterior');
    expect(coverageDelta(41, 40)).toBe('+1 punto desde el escaneo anterior');
    expect(coverageDelta(41.7, 30)).toBe('+11,7 puntos desde el escaneo anterior');
    expect(coverageDelta(30, 35.5)).toBe('−5,5 puntos desde el escaneo anterior');
  });

  it('warningText explica un aviso conocido y nombra uno desconocido', () => {
    expect(warningText('TREE_TRUNCATED')).toMatch(/archivos del repositorio/);
    expect(warningText('RARO')).toBe('Aviso del escaneo: RARO.');
  });
});
