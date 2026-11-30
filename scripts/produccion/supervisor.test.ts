import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Supervisor, type OpcionesSupervisor, type Proceso } from './supervisor.ts';

function procesoFalso(pid: number) {
  let salir!: (motivo: string) => void;
  const fin = new Promise<string>((resolver) => (salir = resolver));
  return { pid, fin, caer: () => salir('código 1'), terminar: () => salir('SIGTERM') };
}

function preparar(extra: Partial<OpcionesSupervisor> = {}) {
  const lanzados: (ReturnType<typeof procesoFalso> & { nombre: string })[] = [];
  const marca = { detenido: false };
  const supervisor = new Supervisor({
    servicios: [
      { nombre: 'uno', entrada: 'uno.js' },
      { nombre: 'dos', entrada: 'dos.js' },
    ],
    lanzar: ({ nombre }): Proceso => {
      const proceso = { ...procesoFalso(lanzados.length + 1), nombre };
      lanzados.push(proceso);
      return proceso;
    },
    detenidoPorUsuario: () => marca.detenido,
    avisar: () => {},
    ...extra,
  });
  const vivos = () => supervisor.estado().servicios.filter((s) => s.pid !== null).length;
  return { supervisor, lanzados, marca, vivos };
}

/** Deja correr las promesas pendientes sin avanzar el reloj. */
const asentar = () => vi.advanceTimersByTimeAsync(0);

describe('Supervisor', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it('arranca cada servicio una sola vez', () => {
    const { supervisor, lanzados } = preparar();
    supervisor.revisar();
    supervisor.revisar();
    expect(lanzados.map((p) => p.nombre)).toEqual(['uno', 'dos']);
  });

  it('relanza el que se cae, con espera creciente y tope', async () => {
    const { supervisor, lanzados } = preparar({ esperaMaximaMs: 3000 });
    supervisor.revisar();
    for (const espera of [1000, 2000, 3000, 3000]) {
      const antes = lanzados.length;
      lanzados
        .filter((p) => p.nombre === 'uno')
        .at(-1)!
        .caer();
      await vi.advanceTimersByTimeAsync(espera - 1);
      supervisor.revisar(); // La revisión periódica no se saltea la espera.
      expect(lanzados).toHaveLength(antes);
      await vi.advanceTimersByTimeAsync(1);
      expect(lanzados).toHaveLength(antes + 1);
    }
    expect(supervisor.estado().servicios[0]).toMatchObject({ reinicios: 4 });
    expect(lanzados.filter((p) => p.nombre === 'dos')).toHaveLength(1);
  });

  it('vuelve a la espera inicial si el proceso había durado', async () => {
    const { supervisor, lanzados } = preparar();
    supervisor.revisar();
    lanzados[0]!.caer();
    await vi.advanceTimersByTimeAsync(1000);
    await vi.advanceTimersByTimeAsync(60_000);
    lanzados.at(-1)!.caer();
    await vi.advanceTimersByTimeAsync(1000);
    expect(lanzados).toHaveLength(4);
  });

  it('la pausa detiene todo y al terminar lo relanza', async () => {
    const { supervisor, lanzados, vivos } = preparar();
    supervisor.revisar();
    await supervisor.pausar();
    await asentar();
    expect(vivos()).toBe(0);
    expect(supervisor.estado().estado).toBe('detenido');
    supervisor.revisar();
    expect(lanzados).toHaveLength(2);
    supervisor.reanudar();
    expect(lanzados).toHaveLength(4);
  });

  it('una pausa cancela el relanzamiento pendiente', async () => {
    const { supervisor, lanzados } = preparar();
    supervisor.revisar();
    lanzados[0]!.caer();
    await asentar();
    await supervisor.pausar();
    await vi.advanceTimersByTimeAsync(120_000);
    expect(lanzados).toHaveLength(2);
  });

  it('respeta la marca de detenido por el usuario', async () => {
    const { supervisor, lanzados, marca, vivos } = preparar();
    marca.detenido = true;
    supervisor.revisar();
    expect(lanzados).toHaveLength(0);
    marca.detenido = false;
    supervisor.revisar();
    marca.detenido = true;
    supervisor.revisar();
    await asentar();
    expect(vivos()).toBe(0);
  });

  it('no relanza si hay que recargar los scripts', async () => {
    const { supervisor, lanzados } = preparar({ recargar: () => true });
    supervisor.revisar();
    await supervisor.pausar();
    supervisor.reanudar();
    expect(lanzados).toHaveLength(2);
  });
});
