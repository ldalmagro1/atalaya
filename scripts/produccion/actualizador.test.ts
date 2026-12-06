import { describe, expect, it } from 'vitest';
import { actualizar, recuperar, type Opciones, type Sistema } from './actualizador.ts';
import type { Estado } from './estado.ts';

const VIEJO = 'a'.repeat(40);
const NUEVO = 'b'.repeat(40);

interface Escenario {
  estado?: Estado;
  head?: string;
  rama?: string;
  cambios?: boolean;
  divergente?: boolean;
  sinRed?: boolean;
  sinServicio?: boolean;
  /** Commits cuya compilación falla o que arrancan mal. */
  noCompila?: string[];
  noArranca?: string[];
  /** Falla al volver atrás. */
  noVuelve?: boolean;
}

/** Clon, base y servicio falsos: la base guarda qué versión la migró por última vez. */
function preparar(escenario: Escenario = {}) {
  const mundo = {
    head: escenario.head ?? VIEJO,
    base: 'datos-viejos',
    compilado: VIEJO,
    pausas: 0,
    pasos: [] as string[],
    avisos: [] as string[],
    estado: escenario.estado ?? ({ instalado: VIEJO } as Estado),
  };
  /** Al soltar la última pausa arranca lo que esté compilado, que puede migrar la base. */
  const arrancar = () => {
    mundo.pasos.push(`arranca ${mundo.compilado[0]}`);
    if (mundo.compilado === NUEVO) mundo.base = 'datos-migrados';
  };
  const sistema: Sistema = {
    rama: () => escenario.rama ?? 'main',
    hayCambiosLocales: () => escenario.cambios ?? false,
    traer: () => {
      if (escenario.sinRed) throw new Error('sin red');
    },
    commit: (ref) => (ref === 'HEAD' ? mundo.head : NUEVO),
    esAncestro: () => !escenario.divergente,
    avanzar: (commit) => {
      mundo.pasos.push(`avanza ${commit[0]}`);
      mundo.head = commit;
    },
    volver: (commit) => {
      if (escenario.noVuelve) throw new Error('git falló');
      mundo.pasos.push(`vuelve ${commit[0]}`);
      mundo.head = commit;
    },
    instalarYCompilar: async () => {
      if (escenario.noCompila?.includes(mundo.head)) throw new Error('no compila');
      mundo.compilado = mundo.head;
      mundo.pasos.push(`compila ${mundo.head[0]}`);
    },
    respaldarBase: () => {
      mundo.pasos.push('respalda');
      return `respaldo:${mundo.base}`;
    },
    restaurarBase: async (respaldo) => {
      expect(mundo.pausas, 'la base se restaura con el servicio detenido').toBeGreaterThan(0);
      mundo.base = respaldo!.replace('respaldo:', '');
      mundo.pasos.push('restaura');
    },
    pausar: async () => {
      mundo.pasos.push('pausa');
      if (escenario.sinServicio) return null;
      mundo.pausas++;
      let activa = true;
      return {
        liberar: () => {
          if (!activa) return;
          activa = false;
          if (--mundo.pausas === 0) arrancar();
        },
      };
    },
    comprobarSalud: async () => {
      expect(mundo.pausas, 'no se comprueba con el servicio pausado').toBe(0);
      return escenario.noArranca?.includes(mundo.compilado) ? 'no responde' : null;
    },
  };
  const opciones: Opciones = {
    sistema,
    leer: () => structuredClone(mundo.estado),
    guardar: (estado) => {
      mundo.estado = structuredClone(estado);
    },
    avisar: (mensaje) => mundo.avisos.push(mensaje),
  };
  return { mundo, opciones };
}

describe('actualizar', () => {
  it('respalda, avanza, compila, arranca y anota la versión instalada', async () => {
    const { mundo, opciones } = preparar();
    expect(await actualizar(opciones)).toBe('actualizada');
    expect(mundo.pasos).toEqual(['pausa', 'respalda', 'avanza b', 'compila b', 'arranca b']);
    expect(mundo.estado).toEqual({ instalado: NUEVO });
  });

  it('sin cambios no detiene ni reinicia nada', async () => {
    const { mundo, opciones } = preparar({ head: NUEVO, estado: { instalado: NUEVO } });
    expect(await actualizar(opciones)).toBe('sin-cambios');
    expect(mundo.pasos).toEqual([]);
  });

  it('aplica un git pull hecho a mano', async () => {
    const { mundo, opciones } = preparar({ head: NUEVO });
    expect(await actualizar(opciones)).toBe('actualizada');
    expect(mundo.pasos).toEqual(['pausa', 'respalda', 'compila b', 'arranca b']);
  });

  it('la primera vez compila y anota la versión', async () => {
    const { mundo, opciones } = preparar({ head: NUEVO, estado: {}, sinServicio: true });
    expect(await actualizar(opciones)).toBe('actualizada');
    expect(mundo.estado).toEqual({ instalado: NUEVO });
    expect(mundo.avisos.join('\n')).toMatch(/no se comprobó el arranque/);
  });

  it.each([
    ['otra rama', { rama: 'ATAL-1-prueba' }],
    ['cambios locales', { cambios: true }],
    ['historia divergente', { divergente: true }],
  ])('con %s no toca nada', async (_caso, escenario) => {
    const { mundo, opciones } = preparar(escenario);
    expect(await actualizar(opciones)).toBe('omitida');
    expect(mundo.pasos).toEqual([]);
    expect(mundo.avisos.join('\n')).toMatch(/Sin actualizar/);
  });

  it('sin red no toca nada', async () => {
    const { mundo, opciones } = preparar({ sinRed: true });
    expect(await actualizar(opciones)).toBe('error');
    expect(mundo.pasos).toEqual([]);
  });

  it('si no compila vuelve a la versión anterior sin tocar la base', async () => {
    const { mundo, opciones } = preparar({ noCompila: [NUEVO] });
    expect(await actualizar(opciones)).toBe('revertida');
    expect(mundo.pasos).toEqual([
      'pausa',
      'respalda',
      'avanza b',
      'vuelve a',
      'compila a',
      'arranca a',
    ]);
    expect(mundo).toMatchObject({ head: VIEJO, base: 'datos-viejos', pausas: 0 });
    expect(mundo.estado).toEqual({ instalado: VIEJO, fallido: NUEVO });
  });

  it('si no arranca bien vuelve a la versión anterior con su base', async () => {
    const { mundo, opciones } = preparar({ noArranca: [NUEVO] });
    expect(await actualizar(opciones)).toBe('revertida');
    expect(mundo).toMatchObject({
      head: VIEJO,
      compilado: VIEJO,
      base: 'datos-viejos',
      pausas: 0,
    });
    expect(mundo.pasos.slice(-4)).toEqual(['vuelve a', 'compila a', 'restaura', 'arranca a']);
    expect(mundo.estado).toEqual({ instalado: VIEJO, fallido: NUEVO });
  });

  it('la corrida programada no reintenta un commit que falló; la manual sí', async () => {
    const estado = { instalado: VIEJO, fallido: NUEVO };
    const programada = preparar({ estado });
    expect(await actualizar({ ...programada.opciones, automatica: true })).toBe('omitida');
    expect(programada.mundo.pasos).toEqual([]);

    const manual = preparar({ estado });
    expect(await actualizar(manual.opciones)).toBe('actualizada');
    expect(manual.mundo.estado).toEqual({ instalado: NUEVO });
  });

  it('si tampoco se puede volver atrás, lo deja anotado para recuperarlo', async () => {
    const { mundo, opciones } = preparar({ noCompila: [NUEVO], noVuelve: true });
    expect(await actualizar(opciones)).toBe('error');
    expect(mundo.pausas).toBe(0);
    expect(mundo.estado.enCurso).toMatchObject({ anterior: VIEJO, nuevo: NUEVO });
    expect(mundo.estado.fallido).toBe(NUEVO);
  });

  it('si no se puede detener el servicio de forma segura, no actualiza', async () => {
    const { mundo, opciones } = preparar();
    opciones.sistema.pausar = async () => {
      throw new Error('hay un gateway fuera del servicio');
    };
    expect(await actualizar(opciones)).toBe('error');
    expect(mundo.pasos).toEqual([]);
    expect(mundo.estado).toEqual({ instalado: VIEJO });
  });
});

describe('recuperar', () => {
  const cortada = (arrancado: boolean): Estado => ({
    instalado: VIEJO,
    enCurso: { anterior: VIEJO, nuevo: NUEVO, respaldo: 'respaldo:datos-viejos', arrancado },
  });

  it('cuenta los fallos seguidos de la recuperación y los borra al lograrla', async () => {
    const { mundo, opciones } = preparar({ head: NUEVO, estado: cortada(false), noVuelve: true });
    expect(await recuperar(opciones)).toBe('error');
    expect(await recuperar(opciones)).toBe('error');
    expect(mundo.estado.enCurso).toBeDefined();
    expect(mundo.estado.recuperacionFallida).toEqual({ fallos: 2, error: 'git falló' });

    opciones.sistema.volver = () => {};
    expect(await recuperar(opciones)).toBe('revertida');
    expect(mundo.estado).toEqual({ instalado: VIEJO });
  });

  it('deshace una actualización que se cortó antes de arrancar', async () => {
    const { mundo, opciones } = preparar({ head: NUEVO, estado: cortada(false) });
    expect(await recuperar(opciones)).toBe('revertida');
    expect(mundo.pasos).toEqual(['pausa', 'vuelve a', 'compila a', 'arranca a']);
    expect(mundo.estado).toEqual({ instalado: VIEJO });
  });

  it('restaura la base si la versión nueva había arrancado', async () => {
    const { mundo, opciones } = preparar({ head: NUEVO, estado: cortada(true) });
    mundo.base = 'datos-migrados';
    await recuperar(opciones);
    expect(mundo.base).toBe('datos-viejos');
  });

  it('sin nada pendiente no hace nada', async () => {
    const { mundo, opciones } = preparar();
    expect(await recuperar(opciones)).toBe('sin-cambios');
    expect(mundo.pasos).toEqual([]);
  });
});
