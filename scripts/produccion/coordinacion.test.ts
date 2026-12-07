import { existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  decidir,
  leerAgenda,
  leerPedido,
  REINTENTO_RECUPERACION_MS,
  ultimoHorario,
} from './agenda.ts';
import { leerAjustes, type Ajustes } from './ajustes.ts';
import { respaldarBase, restaurarBase } from './base.ts';
import {
  consultarServicio,
  Coordinador,
  Emisor,
  escribirJson,
  leerSenal,
  VIGENCIA_ACTUALIZACION_MS,
  VIGENCIA_SERVICIO_MS,
  type InformeServicio,
  type OpcionesCoordinador,
  type Senal,
} from './coordinacion.ts';
import { nivelElevado } from './cuenta.ts';
import { pausarServicio, pedirRestauracion } from './sistema.ts';
import { Supervisor, type Proceso } from './supervisor.ts';

let raiz: string;
let ajustes: Ajustes;
beforeEach(() => {
  raiz = mkdtempSync(join(tmpdir(), 'atalaya-coord-'));
  ajustes = leerAjustes(raiz, {});
});
afterEach(() => rmSync(raiz, { recursive: true, force: true }));

const informe = (extra: Partial<InformeServicio> = {}): InformeServicio => ({
  latido: Date.now(),
  estado: 'corriendo',
  detenidoPorUsuario: false,
  pausa: null,
  restauracion: null,
  bloqueo: null,
  servicios: [{ nombre: 'gateway', pid: 10, reinicios: 0 }],
  ...extra,
});
const escribir = (ruta: string, texto: string) => {
  mkdirSync(dirname(ruta), { recursive: true });
  writeFileSync(ruta, texto);
};

describe('consultarServicio', () => {
  it('devuelve el informe vigente', () => {
    escribirJson(ajustes.informe, informe());
    expect(consultarServicio(ajustes.informe).informe).toMatchObject({ estado: 'corriendo' });
  });

  it('dice por qué no se puede contar con el servicio', () => {
    expect(consultarServicio(ajustes.informe).motivo).toMatch(/nunca informó/);
    escribirJson(ajustes.informe, informe({ latido: Date.now() - VIGENCIA_SERVICIO_MS }));
    expect(consultarServicio(ajustes.informe).motivo).toMatch(/no informa su estado desde/);
    escribir(ajustes.informe, 'no es JSON');
    expect(consultarServicio(ajustes.informe).motivo).toMatch(/no se pudo leer/);
  });

  it.each([
    ['un nombre con caracteres de control', { nombre: '\u001b[2J', pid: 1, reinicios: 0 }],
    ['un pid que no es un número', { nombre: 'gateway', pid: '1', reinicios: 0 }],
  ])('rechaza un informe con %s', (_caso, servicio) => {
    escribir(ajustes.informe, JSON.stringify({ ...informe(), servicios: [servicio] }));
    expect(consultarServicio(ajustes.informe).motivo).toMatch(/formato/);
  });

  it('no copia campos de más', () => {
    escribir(ajustes.informe, JSON.stringify({ ...informe(), extra: 'x', pausa: '../x' }));
    const leido = consultarServicio(ajustes.informe).informe!;
    expect(leido).not.toHaveProperty('extra');
    expect(leido.pausa).toBeNull();
  });
});

describe('señal de la actualización', () => {
  it('late, pide una pausa, la libera y desaparece al cerrar', () => {
    const emisor = new Emisor(ajustes.senal);
    emisor.abrir();
    try {
      expect(leerSenal(ajustes.senal)).toMatchObject({ pausa: null });
      const pausa = emisor.pausar();
      expect(leerSenal(ajustes.senal)).toMatchObject({ pausa: pausa.id });
      pausa.liberar();
      expect(leerSenal(ajustes.senal)).toMatchObject({ pausa: null });
    } finally {
      emisor.cerrar();
    }
    expect(existsSync(ajustes.senal)).toBe(false);
  });

  it('una señal vieja no cuenta', () => {
    escribirJson(ajustes.senal, { latido: Date.now() - VIGENCIA_ACTUALIZACION_MS, pausa: 'a' });
    expect(leerSenal(ajustes.senal)).toBeNull();
  });
});

describe('Coordinador', () => {
  function preparar(opciones: OpcionesCoordinador = {}) {
    let pid = 0;
    const supervisor = new Supervisor({
      servicios: [{ nombre: 'uno', entrada: 'uno.js' }],
      lanzar: (): Proceso => {
        let salir!: (motivo: string) => void;
        const fin = new Promise<string>((resolver) => (salir = resolver));
        return { pid: ++pid, fin, terminar: () => salir('SIGTERM') };
      },
      detenidoPorUsuario: () => false,
      avisar: () => {},
    });
    const avisos: string[] = [];
    const coordinador = new Coordinador(supervisor, (aviso) => avisos.push(aviso), opciones);
    const vivos = () => supervisor.estado().servicios.filter((s) => s.pid !== null).length;
    return { coordinador, vivos, avisos };
  }
  const senal = (pausa: string | null, restaurar: Senal['restaurar'] = null): Senal => ({
    latido: Date.now(),
    pausa,
    restaurar,
  });

  it('informa el bloqueo de la recuperación y lo avisa una sola vez en el log', () => {
    let bloqueo: { fallos: number; error: string } | null = null;
    const { coordinador, avisos } = preparar({ bloqueo: () => bloqueo });
    expect(coordinador.revisar(null, true).bloqueo).toBeNull();

    bloqueo = { fallos: 3, error: 'index file corrupt' };
    expect(coordinador.revisar(null, true).bloqueo).toEqual(bloqueo);
    coordinador.revisar(null, true);
    const atencion = avisos.filter((aviso) => aviso.startsWith('ATENCIÓN: la plataforma sigue'));
    expect(atencion).toHaveLength(1);
    expect(atencion[0]).toContain('index file corrupt');

    // Sin actualización a medias no hay bloqueo, aunque el estado guardado lo sugiera.
    expect(coordinador.revisar(null, false).bloqueo).toBeNull();
  });

  it('confirma la pausa solo cuando no queda ningún proceso, y después relanza', async () => {
    const { coordinador, vivos } = preparar();
    expect(coordinador.revisar(null, false).pausa).toBeNull();
    expect(vivos()).toBe(1);
    expect(coordinador.revisar(senal('p1'), false).pausa).toBeNull();
    await vi.waitFor(() => expect(coordinador.revisar(senal('p1'), false).pausa).toBe('p1'));
    expect(coordinador.revisar(senal('p2'), false).pausa).toBe('p2');
    coordinador.revisar(senal(null), true);
    expect(vivos()).toBe(1);
  });

  it('confirma la pausa recién después de barrer procesos sueltos, y avisa si encontró', async () => {
    let terminarBarrido!: () => void;
    const barrer = vi.fn(
      () =>
        new Promise<{ terminados: number; fallidos: number }>((resolver) => {
          terminarBarrido = () => resolver({ terminados: 2, fallidos: 0 });
        }),
    );
    const { coordinador, avisos } = preparar({ barrer });
    coordinador.revisar(null, false);
    coordinador.revisar(senal('p1'), false);
    await vi.waitFor(() => {
      coordinador.revisar(senal('p1'), false);
      expect(barrer).toHaveBeenCalledTimes(1);
    });
    expect(coordinador.revisar(senal('p1'), false).pausa).toBeNull();
    terminarBarrido();
    await vi.waitFor(() => expect(coordinador.revisar(senal('p1'), false).pausa).toBe('p1'));
    expect(avisos.some((aviso) => aviso.includes('ATENCIÓN: se terminaron 2 procesos'))).toBe(true);
    expect(avisos.some((aviso) => aviso.includes('tardó'))).toBe(false);
    // Mientras sigue detenido no vuelve a barrer en cada ciclo.
    coordinador.revisar(senal('p1'), false);
    expect(barrer).toHaveBeenCalledTimes(1);
  });

  it('anota en el log cuánto tardó un barrido lento', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      let terminarBarrido!: () => void;
      const barrer = vi.fn(
        () =>
          new Promise<{ terminados: number; fallidos: number }>((resolver) => {
            terminarBarrido = () => resolver({ terminados: 0, fallidos: 0 });
          }),
      );
      const { coordinador, avisos } = preparar({ barrer });
      coordinador.revisar(null, false);
      coordinador.revisar(senal('p1'), false);
      await vi.waitFor(() => {
        coordinador.revisar(senal('p1'), false);
        expect(barrer).toHaveBeenCalledTimes(1);
      });
      vi.setSystemTime(Date.now() + 43_000);
      terminarBarrido();
      await vi.waitFor(() => expect(coordinador.revisar(senal('p1'), false).pausa).toBe('p1'));
      expect(avisos).toContain('El barrido de procesos sueltos tardó 43 s.');
    } finally {
      vi.useRealTimers();
    }
  });

  it('restaura la base una sola vez por pedido y solo con los procesos detenidos', async () => {
    const restaurar = vi.fn();
    const { coordinador } = preparar({ restaurar });
    const pedido = { id: 'r1', respaldo: 'respaldo-a' };
    coordinador.revisar(null, false);
    expect(coordinador.revisar(senal(null, pedido), false).restauracion).toBeNull();
    expect(restaurar).not.toHaveBeenCalled();
    coordinador.revisar(senal('p1', pedido), false);
    await vi.waitFor(() =>
      expect(coordinador.revisar(senal('p1', pedido), false).restauracion).toEqual({
        id: 'r1',
        error: null,
      }),
    );
    coordinador.revisar(senal('p1', pedido), false);
    expect(restaurar).toHaveBeenCalledTimes(1);
    expect(restaurar).toHaveBeenCalledWith('respaldo-a');
  });

  it('informa el error de la restauración', async () => {
    const { coordinador } = preparar({
      restaurar: () => {
        throw new Error('sin respaldo');
      },
    });
    const pedido = { id: 'r1', respaldo: null };
    coordinador.revisar(senal('p1', pedido), true);
    await vi.waitFor(() =>
      expect(coordinador.revisar(senal('p1', pedido), true).restauracion).toEqual({
        id: 'r1',
        error: 'sin respaldo',
      }),
    );
  });

  it('con una actualización a medias y nadie atendiéndola, no arranca', () => {
    const { coordinador, vivos } = preparar();
    coordinador.revisar(null, true);
    expect(vivos()).toBe(0);
    coordinador.revisar(null, false);
    expect(vivos()).toBe(1);
  });
});

describe('restauración pedida al servicio', () => {
  it('la señal solo acepta un nombre de respaldo, no una ruta', () => {
    escribirJson(ajustes.senal, {
      latido: Date.now(),
      pausa: null,
      restaurar: { id: 'r1', respaldo: '../x' },
    });
    expect(leerSenal(ajustes.senal)?.restaurar).toBeNull();
    escribirJson(ajustes.senal, {
      latido: Date.now(),
      pausa: null,
      restaurar: { id: 'r1', respaldo: null },
    });
    expect(leerSenal(ajustes.senal)?.restaurar).toEqual({ id: 'r1', respaldo: null });
    expect(() => new Emisor(ajustes.senal).restaurar('a/b')).toThrow(/inválido/);
  });

  it('el error que informa el servicio llega saneado', () => {
    const error = 'mal[2J' + 'x'.repeat(400);
    escribir(ajustes.informe, JSON.stringify({ ...informe(), restauracion: { id: 'r1', error } }));
    const leido = consultarServicio(ajustes.informe).informe!.restauracion!;
    expect(leido.error).not.toContain('');
    expect(leido.error!.length).toBe(300);
  });

  /** Un servicio que atiende cada restauración que ve, con el resultado indicado. */
  function servicioQueRestaura(error: string | null) {
    const responder = () => {
      const pedido = leerSenal(ajustes.senal)?.restaurar;
      const restauracion = pedido ? { id: pedido.id, error } : null;
      escribirJson(ajustes.informe, informe({ restauracion }));
    };
    return setInterval(responder, 10);
  }

  it('espera a que el servicio la haga y suelta el pedido', async () => {
    const emisor = new Emisor(ajustes.senal);
    const reloj = servicioQueRestaura(null);
    try {
      const respaldo = join(ajustes.respaldos, 'respaldo-a');
      await pedirRestauracion(ajustes, emisor, respaldo, { intervaloMs: 10 });
      expect(leerSenal(ajustes.senal)?.restaurar).toBeNull();
    } finally {
      clearInterval(reloj);
    }
  });

  it('falla si el servicio no puede, si no responde o si el respaldo no está en respaldos/', async () => {
    const emisor = new Emisor(ajustes.senal);
    const reloj = servicioQueRestaura('sin respaldo');
    try {
      await expect(pedirRestauracion(ajustes, emisor, null, { intervaloMs: 10 })).rejects.toThrow(
        /no pudo restaurar la base: sin respaldo/,
      );
    } finally {
      clearInterval(reloj);
    }
    await expect(
      pedirRestauracion(ajustes, emisor, null, { esperaMs: 50, intervaloMs: 10 }),
    ).rejects.toThrow(/no restauró la base a tiempo/);
    await expect(pedirRestauracion(ajustes, emisor, join(raiz, 'otro'))).rejects.toThrow(
      /no está en/,
    );
  });
});

describe('pausarServicio', () => {
  const opciones = (problema: string | null) => ({
    pausaMs: 200,
    intervaloMs: 10,
    problema: async () => problema,
  });
  const caido = opciones('el gateway no responde');

  it('sin servicio y sin nadie en el puerto, no hay nada que pausar', async () => {
    const resultado = await pausarServicio(ajustes, new Emisor(ajustes.senal), false, caido);
    expect(resultado).toEqual({ pausa: null, habiaServicio: false });
  });

  it('si el puerto responde y no hay informe, dice el motivo real', async () => {
    escribirJson(ajustes.informe, informe({ latido: 1 }));
    await expect(
      pausarServicio(ajustes, new Emisor(ajustes.senal), false, opciones(null)),
    ).rejects.toThrow(/no se puede contar con el servicio: el servicio no informa su estado/);
  });

  it('si el servicio no cumple la pausa, la libera y no culpa a otro gateway', async () => {
    escribirJson(ajustes.informe, informe());
    await expect(
      pausarServicio(ajustes, new Emisor(ajustes.senal), false, opciones(null)),
    ).rejects.toThrow(/no cumplió la pausa/);
    expect(leerSenal(ajustes.senal)?.pausa).toBeNull();
  });

  /** Un servicio que cumple cada pausa que ve. */
  function servicioObediente(detenidoPorUsuario = false) {
    const responder = () =>
      escribirJson(
        ajustes.informe,
        informe({ pausa: leerSenal(ajustes.senal)?.pausa ?? null, detenidoPorUsuario }),
      );
    responder();
    return setInterval(responder, 10);
  }

  it('con la pausa cumplida y el puerto libre, la devuelve', async () => {
    const reloj = servicioObediente();
    try {
      const { pausa } = await pausarServicio(ajustes, new Emisor(ajustes.senal), false, caido);
      expect(pausa).not.toBeNull();
      pausa!.liberar();
    } finally {
      clearInterval(reloj);
    }
  });

  it('si otro gateway sigue respondiendo con el servicio detenido, lo pide detener', async () => {
    const reloj = servicioObediente();
    try {
      await expect(
        pausarServicio(ajustes, new Emisor(ajustes.senal), false, opciones(null)),
      ).rejects.toThrow(/fuera del servicio/);
    } finally {
      clearInterval(reloj);
    }
  });

  it('si el usuario lo detuvo, no queda pausa que soltar', async () => {
    const reloj = servicioObediente(true);
    try {
      const resultado = await pausarServicio(ajustes, new Emisor(ajustes.senal), false, caido);
      expect(resultado).toEqual({ pausa: null, habiaServicio: true });
    } finally {
      clearInterval(reloj);
    }
  });
});

describe('agenda', () => {
  const ahora = new Date(2026, 10, 29, 12, 0).getTime();
  const alDia = { automatica: ahora };
  const base = { estado: {}, agenda: alDia, pedido: null, hora: '04:00', ahora };
  const enCurso = { enCurso: { anterior: 'a', nuevo: 'b', arrancado: false } };

  it('el último horario es el de hoy o el de ayer', () => {
    expect(ultimoHorario('04:00', ahora)).toBe(new Date(2026, 10, 29, 4, 0).getTime());
    expect(ultimoHorario('23:30', ahora)).toBe(new Date(2026, 10, 28, 23, 30).getTime());
    expect(() => ultimoHorario('25:00', ahora)).toThrow(/Hora inválida/);
  });

  it('corre la diaria una vez, también si el equipo estaba apagado a la hora', () => {
    expect(decidir({ ...base, agenda: {} })).toBe('auto');
    expect(decidir(base)).toBeNull();
    const anteayer = new Date(2026, 10, 27, 4, 0).getTime();
    expect(decidir({ ...base, agenda: { automatica: anteayer } })).toBe('auto');
  });

  it('atiende cada pedido una sola vez', () => {
    expect(decidir({ ...base, pedido: 'p1' })).toBe('manual');
    const atendido = { ...alDia, pedido: { id: 'p1' } };
    expect(decidir({ ...base, agenda: atendido, pedido: 'p1' })).toBeNull();
  });

  it('recupera lo que quedó a medias, sin reintentar cada minuto', () => {
    expect(decidir({ ...base, estado: enCurso, agenda: {} })).toBe('recuperar');
    const reciente = { recuperacion: ahora - 60_000 };
    expect(decidir({ ...base, estado: enCurso, agenda: reciente })).toBeNull();
    const vieja = { recuperacion: ahora - REINTENTO_RECUPERACION_MS };
    expect(decidir({ ...base, estado: enCurso, agenda: vieja })).toBe('recuperar');
  });

  it('del pedido solo toma un identificador válido', () => {
    escribir(ajustes.pedido, '{"id":"abc","rama":"otra"}');
    expect(leerPedido(ajustes.pedido)).toBe('abc');
    escribir(ajustes.pedido, '{"id":"a b; rm"}');
    expect(leerPedido(ajustes.pedido)).toBeNull();
  });
});

describe('respaldo con enlaces plantados en data/', () => {
  it('no copia ni restaura a través de un enlace duro', () => {
    const ajeno = join(raiz, 'codigo.ts');
    writeFileSync(ajeno, 'codigo');
    mkdirSync(dirname(ajustes.base), { recursive: true });
    linkSync(ajeno, ajustes.base);
    expect(() => respaldarBase(ajustes.base, ajustes.respaldos, 'abc')).toThrow(/enlace/);

    rmSync(ajustes.base);
    writeFileSync(ajustes.base, 'base');
    const respaldo = respaldarBase(ajustes.base, ajustes.respaldos, 'abc')!;
    rmSync(ajustes.base);
    linkSync(ajeno, ajustes.base);
    restaurarBase(ajustes.base, respaldo);
    expect(readFileSync(ajeno, 'utf8')).toBe('codigo');
    expect(readFileSync(ajustes.base, 'utf8')).toBe('base');
  });
});

describe('nivelElevado', () => {
  it('reconoce los niveles alto y de sistema, no el medio', () => {
    expect(nivelElevado('"Etiqueta","Label","S-1-16-12288",""')).toBe(true);
    expect(nivelElevado('"Etiqueta","Label","S-1-16-16384",""')).toBe(true);
    expect(nivelElevado('"Etiqueta","Label","S-1-16-8192",""')).toBe(false);
  });
});

describe('leerAgenda', () => {
  it.each([
    ['llena de ceros', String.fromCharCode(0).repeat(164)],
    ['vacía', ''],
    ['que no es un objeto', 'null'],
  ])('trata como vacía una agenda %s y lo avisa', (_caso, contenido) => {
    const carpeta = mkdtempSync(join(tmpdir(), 'agenda-'));
    const ruta = join(carpeta, 'agenda.json');
    writeFileSync(ruta, contenido);
    const avisos: string[] = [];
    expect(leerAgenda(ruta, (mensaje) => avisos.push(mensaje))).toEqual({});
    expect(avisos).toHaveLength(1);
    rmSync(carpeta, { recursive: true, force: true });
  });

  it('propaga los errores que no son de contenido', () => {
    expect(() => leerAgenda(tmpdir())).toThrow(/EISDIR/);
  });
});
