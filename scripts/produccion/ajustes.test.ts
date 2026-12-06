import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { leerAjustes } from './ajustes.ts';

describe('hora de la actualización (UPDATE_TIME)', () => {
  let base: string;
  let clon: string;

  beforeEach(() => {
    base = mkdtempSync(join(tmpdir(), 'atalaya-ajustes-'));
    clon = join(base, 'clon');
    mkdirSync(clon);
  });
  afterEach(() => rmSync(base, { recursive: true, force: true }));

  it('por defecto es 04:00', () => {
    expect(leerAjustes(clon, {}).horaActualizacion).toBe('04:00');
    expect(leerAjustes(clon, { UPDATE_TIME: '' }).horaActualizacion).toBe('04:00');
  });

  it('sale del entorno o del .env, y el entorno gana', () => {
    writeFileSync(join(clon, '.env'), 'UPDATE_TIME=02:15\n');
    expect(leerAjustes(clon, {}).horaActualizacion).toBe('02:15');
    expect(leerAjustes(clon, { UPDATE_TIME: '23:30' }).horaActualizacion).toBe('23:30');
  });

  it.each(['25:00', '4:00', '04:60', 'a las cuatro'])(
    'rechaza «%s» nombrando la variable',
    (valor) => {
      expect(() => leerAjustes(clon, { UPDATE_TIME: valor })).toThrow(/UPDATE_TIME/);
    },
  );
});
