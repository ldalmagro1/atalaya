import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { leerAjustes } from './ajustes.ts';
import { respaldarBase, restaurarBase } from './base.ts';
import {
  bloqueoDe,
  conFalloDeRecuperacion,
  FALLOS_PARA_BLOQUEO,
  guardarEstado,
  leerEstado,
  type Estado,
} from './estado.ts';
import { Registro } from './registro.ts';
import { alertasDeAcceso, problemaDeSalud } from './salud.ts';

let carpeta: string;
beforeEach(() => void (carpeta = mkdtempSync(join(tmpdir(), 'atalaya-prod-'))));
afterEach(() => rmSync(carpeta, { recursive: true, force: true }));

const leer = (ruta: string) => readFileSync(ruta, 'utf8');

describe('respaldo de la base', () => {
  it('copia la base con su journal y la restaura tal cual', () => {
    const base = join(carpeta, 'atalaya.db');
    writeFileSync(base, 'base-vieja');
    writeFileSync(`${base}-wal`, 'journal-viejo');
    const respaldo = respaldarBase(base, join(carpeta, 'respaldos'), 'abc1234')!;

    writeFileSync(base, 'base-nueva');
    writeFileSync(`${base}-shm`, 'sobra');
    restaurarBase(base, respaldo);

    expect(leer(base)).toBe('base-vieja');
    expect(leer(`${base}-wal`)).toBe('journal-viejo');
    expect(existsSync(`${base}-shm`)).toBe(false);
  });

  it('si no había base, restaurar la borra', () => {
    const base = join(carpeta, 'atalaya.db');
    expect(respaldarBase(base, join(carpeta, 'respaldos'), 'abc')).toBeNull();
    writeFileSync(base, 'creada-por-la-version-nueva');
    restaurarBase(base, null);
    expect(existsSync(base)).toBe(false);
  });

  it('no borra la base si el respaldo no está', () => {
    const base = join(carpeta, 'atalaya.db');
    writeFileSync(base, 'intacta');
    expect(() => restaurarBase(base, join(carpeta, 'no-existe'))).toThrow(/no tiene la base/);
    expect(leer(base)).toBe('intacta');
  });

  it('conserva solo los últimos respaldos', async () => {
    const base = join(carpeta, 'atalaya.db');
    const respaldos = join(carpeta, 'respaldos');
    writeFileSync(base, 'x');
    for (const etiqueta of ['uno', 'dos', 'tres']) {
      respaldarBase(base, respaldos, etiqueta, 2);
      await new Promise((seguir) => setTimeout(seguir, 5));
    }
    expect(readdirSync(respaldos).map((nombre) => nombre.split('Z-')[1])).toEqual(['dos', 'tres']);
  });
});

describe('Registro', () => {
  it('rota por tamaño y conserva un número fijo de copias', () => {
    const ruta = join(carpeta, 'logs', 'servicio.log');
    const registro = new Registro(ruta, { maxBytes: 4, copias: 2 });
    for (const texto of ['uno\n', 'dos\n', 'tres\n', 'cuatro\n']) registro.escribir(texto);
    expect(leer(ruta)).toBe('cuatro\n');
    expect(leer(`${ruta}.1`)).toBe('tres\n');
    expect(leer(`${ruta}.2`)).toBe('dos\n');
    expect(existsSync(`${ruta}.3`)).toBe(false);
  });
});

describe('leerAjustes', () => {
  it('usa los valores por defecto sin .env', () => {
    const ajustes = leerAjustes(carpeta, {});
    expect(ajustes.puertoGateway).toBe(3001);
    expect(ajustes.base).toBe(join(carpeta, 'data', 'atalaya.db'));
  });

  it('lee del .env solo la base y el puerto, y el entorno gana', () => {
    writeFileSync(
      join(carpeta, '.env'),
      'DB_PATH=./otra.db\nGATEWAY_PORT=4000\nGITHUB_TOKEN=valor-secreto\n',
    );
    const env: NodeJS.ProcessEnv = { GATEWAY_PORT: '5000' };
    const ajustes = leerAjustes(carpeta, env);
    expect(ajustes).toMatchObject({ base: join(carpeta, 'otra.db'), puertoGateway: 5000 });
    expect(JSON.stringify(ajustes)).not.toContain('valor-secreto');
    expect(env).toEqual({ GATEWAY_PORT: '5000' });
  });
});

describe('estado de la actualización', () => {
  it('se guarda y se lee; dañado, avisa', () => {
    const ruta = join(carpeta, 'data', 'actualizacion.json');
    expect(leerEstado(ruta)).toEqual({});
    guardarEstado(ruta, { instalado: 'abc' });
    expect(leerEstado(ruta)).toEqual({ instalado: 'abc' });
    writeFileSync(ruta, '{');
    expect(() => leerEstado(ruta)).toThrow(/dañado/);
  });
});

describe('bloqueo de la recuperación', () => {
  const enCurso = { anterior: 'a', nuevo: 'b', arrancado: false };

  it('guarda solo la primera línea del motivo y suma los fallos', () => {
    const uno = conFalloDeRecuperacion(
      { enCurso },
      'Command failed: git reset\nerror: bad signature',
    );
    expect(uno.recuperacionFallida).toEqual({ fallos: 1, error: 'Command failed: git reset' });
    expect(conFalloDeRecuperacion(uno, 'otro').recuperacionFallida).toEqual({
      fallos: 2,
      error: 'otro',
    });
  });

  it('bloquea al llegar al umbral y solo con una actualización a medias', () => {
    let estado: Estado = { enCurso };
    for (let i = 1; i < FALLOS_PARA_BLOQUEO; i++) {
      estado = conFalloDeRecuperacion(estado, 'x');
      expect(bloqueoDe(estado)).toBeNull();
    }
    estado = conFalloDeRecuperacion(estado, 'x');
    expect(bloqueoDe(estado)).toEqual({ fallos: FALLOS_PARA_BLOQUEO, error: 'x' });
    expect(bloqueoDe({ recuperacionFallida: estado.recuperacionFallida! })).toBeNull();
  });
});

describe('problemaDeSalud', () => {
  const falso = (salud: unknown, tipo = 'text/html') =>
    (async (url: string | URL | Request) =>
      String(url).endsWith('/api/health')
        ? Response.json(salud)
        : new Response('<html>', { headers: { 'content-type': tipo } })) as typeof fetch;

  it('sana si todas las herramientas responden y se sirve la web', async () => {
    expect(await problemaDeSalud(1, falso({ tools: [{ id: 'a', ok: true }] }))).toBeNull();
  });

  it('informa herramientas caídas, web ausente y gateway sin respuesta', async () => {
    expect(await problemaDeSalud(1, falso({ tools: [{ id: 'a', ok: false }] }))).toMatch(/: a$/);
    expect(await problemaDeSalud(1, falso({ tools: [] }, 'application/json'))).toMatch(/web/);
    const sinRed = (async () => {
      throw new Error('ECONNREFUSED');
    }) as typeof fetch;
    expect(await problemaDeSalud(1, sinRed)).toBe('el gateway no responde');
  });
});

describe('alertas de acceso en el estado', () => {
  const responde = (cuerpo: unknown, status = 200) =>
    (async () => new Response(JSON.stringify(cuerpo), { status })) as typeof fetch;

  it('escribe una línea por alerta abierta', async () => {
    const lineas = await alertasDeAcceso(
      3001,
      responde({
        alerts: [
          {
            kind: 'foreign_email',
            detail: 'i***@otro.test',
            occurrences: 2,
            lastSeenAt: '2026-03-15T12:00:00.000Z',
          },
        ],
      }),
    );
    expect(lineas).toHaveLength(1);
    expect(lineas[0]).toMatch(
      /^ALERTA de acceso: .*no autorizado \(i\*\*\*@otro\.test\)\. Veces: 2/,
    );
  });

  it('sin alertas, sin la ruta o sin gateway no escribe nada', async () => {
    const caido = (async () => Promise.reject(new Error('sin red'))) as typeof fetch;
    for (const fetchFn of [responde({ alerts: [] }), responde({}, 404), caido]) {
      expect(await alertasDeAcceso(3001, fetchFn)).toEqual([]);
    }
  });
});
