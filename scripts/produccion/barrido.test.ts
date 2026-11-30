import type { ExecFileException } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { LIMITE_BARRIDO_MS, motivoDeFallo } from './barrido.ts';
import { PLAZO_PAUSA_MS } from './sistema.ts';

const fallo = (extra: Partial<ExecFileException>): ExecFileException =>
  Object.assign(new Error('Command failed: powershell.exe -EncodedCommand AAAA'), {
    cmd: 'powershell.exe -EncodedCommand AAAA',
    ...extra,
  });

describe('motivoDeFallo', () => {
  it('dice si se cortó por tiempo, sin la línea de comandos', () => {
    const motivo = motivoDeFallo(fallo({ killed: true, signal: 'SIGTERM' }), '');
    expect(motivo).toBe(`no terminó en ${LIMITE_BARRIDO_MS / 1000} s`);
    expect(motivo).not.toContain('EncodedCommand');
  });

  it('saca el texto del error de la salida CLIXML de PowerShell', () => {
    const errores =
      '#< CLIXML\r\n<Objs Version="1.1.0.1"><S S="Error">Acceso denegado_x000D__x000A_</S>' +
      '<S S="Error">en línea 3_x000D__x000A_</S></Objs>';
    expect(motivoDeFallo(fallo({ code: 1 }), errores)).toBe(
      'PowerShell terminó con 1: Acceso denegado en línea 3',
    );
  });

  it('acota el detalle', () => {
    const motivo = motivoDeFallo(fallo({ code: 1 }), 'x'.repeat(1000));
    expect(motivo.length).toBeLessThan(350);
  });
});

describe('PLAZO_PAUSA_MS', () => {
  it('alcanza para detener a los hijos y para el barrido más lento', () => {
    // Detener a los hijos: a los 10 s se los fuerza.
    expect(PLAZO_PAUSA_MS).toBeGreaterThanOrEqual(LIMITE_BARRIDO_MS + 10_000);
  });
});
