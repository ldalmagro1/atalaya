import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { leerAjustes } from './ajustes.ts';

describe('ajustes de producción', () => {
  let base: string;
  let clon: string;

  beforeEach(() => {
    base = mkdtempSync(join(tmpdir(), 'atalaya-ajustes-'));
    clon = join(base, 'clon');
    mkdirSync(clon);
  });
  afterEach(() => rmSync(base, { recursive: true, force: true }));

  it('el puerto por defecto es 3001 y el entorno gana sobre el .env', () => {
    expect(leerAjustes(clon, {}).puertoGateway).toBe(3001);
    writeFileSync(join(clon, '.env'), 'GATEWAY_PORT=3050\n');
    expect(leerAjustes(clon, {}).puertoGateway).toBe(3050);
    expect(leerAjustes(clon, { GATEWAY_PORT: '3060' }).puertoGateway).toBe(3060);
  });

  it('ya no lee UPDATE_TIME: la actualización es manual', () => {
    expect(leerAjustes(clon, { UPDATE_TIME: '02:15' })).not.toHaveProperty('horaActualizacion');
  });
});
