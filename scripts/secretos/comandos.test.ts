import { describe, expect, it, vi } from 'vitest';
import { createOsSecretStore, type Keyring } from '../../packages/core/src/secrets/index.ts';
import {
  activarAlmacen,
  ejecutar,
  ErrorDeUso,
  secretosDelEnv,
  vaciarEnv,
  type Contexto,
} from './comandos.ts';

const CENTINELA_GH = 'ghp_centinela-github-0123456789abcdef';
const CENTINELA_JIRA = 'centinela-jira-0123456789abcdef';
const CENTINELA_INTERNO = 'centinela-interno-0123456789abcdef0123456789';

function almacenFalso() {
  const datos = new Map<string, string>();
  const keyring: Keyring = {
    Entry: class {
      private readonly clave: string;
      constructor(servicio: string, usuario: string) {
        this.clave = `${servicio}|${usuario}`;
      }
      getPassword() {
        return datos.get(this.clave) ?? null;
      }
      setPassword(valor: string) {
        datos.set(this.clave, valor);
      }
      deleteCredential() {
        return datos.delete(this.clave);
      }
    },
  };
  return { almacen: createOsSecretStore({ keyring, installation: 'prueba' }), datos };
}

function contexto(opciones: { env?: string | null; valor?: string; acepta?: boolean } = {}) {
  const { almacen, datos } = almacenFalso();
  let env = opciones.env === undefined ? null : opciones.env;
  const salida: string[] = [];
  const confirmar = vi.fn(async () => opciones.acepta ?? true);
  const leerOculto = vi.fn(async () => opciones.valor ?? '');
  const ctx: Contexto = {
    almacen,
    leerOculto,
    confirmar,
    env: { leer: () => env, escribir: (texto) => void (env = texto) },
    imprimir: (linea) => void salida.push(linea),
  };
  return { ctx, datos, salida, confirmar, leerOculto, env: () => env };
}

const ENV_CON_SECRETOS = [
  'GATEWAY_PORT=3001',
  `INTERNAL_TOKEN=${CENTINELA_INTERNO}   # aleatorio`,
  `GITHUB_TOKEN=${CENTINELA_GH}`,
  'JIRA_BASE_URL=https://sitio.atlassian.net',
  `JIRA_API_TOKEN=${CENTINELA_JIRA}`,
  '',
].join('\n');

describe('set', () => {
  it('pide el valor sin eco y lo guarda', async () => {
    const { ctx, datos, salida, leerOculto } = contexto({ valor: `  ${CENTINELA_GH}  ` });
    expect(await ejecutar(ctx, 'set', ['GITHUB_TOKEN'])).toBe(0);
    expect(leerOculto).toHaveBeenCalledOnce();
    expect([...datos.values()]).toEqual([CENTINELA_GH]);
    expect(salida.join('\n')).not.toContain(CENTINELA_GH);
  });

  it('acepta el valor de un archivo y rechaza vacío, nombres ajenos y argumentos de más', async () => {
    const a = contexto();
    await ejecutar(a.ctx, 'set', ['INTERNAL_TOKEN'], { valor: CENTINELA_INTERNO });
    expect(a.leerOculto).not.toHaveBeenCalled();
    expect([...a.datos.values()]).toEqual([CENTINELA_INTERNO]);

    const b = contexto({ valor: '   ' });
    await expect(ejecutar(b.ctx, 'set', ['GITHUB_TOKEN'])).rejects.toThrow(/vacío/);
    await expect(ejecutar(b.ctx, 'set', ['PATH'])).rejects.toThrow(/Nombre de secreto/);
    await expect(ejecutar(b.ctx, 'set', [])).rejects.toThrow(ErrorDeUso);
    expect(b.datos.size).toBe(0);
  });

  it('un nombre ajeno (por ejemplo un valor pegado por error) no se repite en el error', async () => {
    const { ctx } = contexto();
    let mensaje = '';
    try {
      await ejecutar(ctx, 'set', [CENTINELA_GH]);
    } catch (error) {
      mensaje = (error as Error).message;
    }
    expect(mensaje).toMatch(/Nombre de secreto/);
    expect(mensaje).not.toContain(CENTINELA_GH);
  });
});

describe('delete y list', () => {
  it('borra, avisa si no estaba y list no muestra valores', async () => {
    const { ctx, salida } = contexto();
    await ejecutar(ctx, 'list', []);
    expect(salida).toEqual(['(el almacén no tiene secretos)']);
    await ejecutar(ctx, 'set', ['GITHUB_TOKEN'], { valor: CENTINELA_GH });
    await ejecutar(ctx, 'set', ['JIRA_API_TOKEN'], { valor: CENTINELA_JIRA });
    salida.length = 0;
    await ejecutar(ctx, 'list', []);
    expect(salida).toEqual(['GITHUB_TOKEN', 'JIRA_API_TOKEN']);
    expect(salida.join('')).not.toMatch(/centinela/);
    salida.length = 0;
    await ejecutar(ctx, 'delete', ['GITHUB_TOKEN']);
    await ejecutar(ctx, 'delete', ['GITHUB_TOKEN']);
    expect(salida).toEqual(['Borrado GITHUB_TOKEN.', 'GITHUB_TOKEN no estaba en el almacén.']);
    await expect(ejecutar(ctx, 'delete', [])).rejects.toThrow(ErrorDeUso);
    await expect(ejecutar(ctx, 'list', ['x'])).rejects.toThrow(ErrorDeUso);
  });
});

describe('migrar', () => {
  it('mueve los secretos al almacén y deja el .env sin valores', async () => {
    const { ctx, datos, salida, confirmar, env } = contexto({ env: ENV_CON_SECRETOS });
    expect(await ejecutar(ctx, 'migrar', [])).toBe(0);
    expect(confirmar).toHaveBeenCalledOnce();
    expect([...datos.values()].sort()).toEqual(
      [CENTINELA_GH, CENTINELA_INTERNO, CENTINELA_JIRA].sort(),
    );
    const resultado = env()!;
    for (const centinela of [CENTINELA_GH, CENTINELA_INTERNO, CENTINELA_JIRA]) {
      expect(resultado).not.toContain(centinela);
    }
    expect(resultado).toContain('GATEWAY_PORT=3001');
    expect(resultado).toContain('JIRA_BASE_URL=https://sitio.atlassian.net');
    expect(resultado).toMatch(/^GITHUB_TOKEN=$/m);
    expect(resultado).toMatch(/^SECRETS_BACKEND=os$/m);
    expect(salida.join('\n')).not.toMatch(/centinela/);
    // Migrar de nuevo no encuentra nada.
    expect(await ejecutar(ctx, 'migrar', [])).toBe(0);
    expect(salida.at(-1)).toMatch(/nada que migrar/);
  });

  it('sin confirmación no cambia nada', async () => {
    const { ctx, datos, env } = contexto({ env: ENV_CON_SECRETOS, acepta: false });
    expect(await ejecutar(ctx, 'migrar', [])).toBe(1);
    expect(datos.size).toBe(0);
    expect(env()).toBe(ENV_CON_SECRETOS);
  });

  it('con --sin-vaciar solo copia, y vaciar-env deja el .env sin valores', async () => {
    const { ctx, datos, env } = contexto({ env: ENV_CON_SECRETOS });
    await ejecutar(ctx, 'migrar', [], { sinVaciar: true, confirmado: true });
    expect(datos.size).toBe(3);
    expect(env()).toBe(ENV_CON_SECRETOS);
    await ejecutar(ctx, 'vaciar-env', ['GITHUB_TOKEN', 'JIRA_API_TOKEN'], { confirmado: true });
    expect(env()).not.toContain(CENTINELA_GH);
    expect(env()).not.toContain(CENTINELA_JIRA);
    expect(env()).toContain(CENTINELA_INTERNO);
  });

  it('vaciar-env pide confirmación y valida sus argumentos', async () => {
    const { ctx, env } = contexto({ env: ENV_CON_SECRETOS, acepta: false });
    expect(await ejecutar(ctx, 'vaciar-env', ['GITHUB_TOKEN'])).toBe(1);
    expect(env()).toBe(ENV_CON_SECRETOS);
    await expect(ejecutar(ctx, 'vaciar-env', [])).rejects.toThrow(ErrorDeUso);
    await expect(ejecutar(ctx, 'vaciar-env', ['PATH'])).rejects.toThrow(/Nombre de secreto/);
    const sinEnv = contexto();
    await expect(ejecutar(sinEnv.ctx, 'vaciar-env', ['GITHUB_TOKEN'])).rejects.toThrow(/No hay/);
  });

  it('no toca el .env si el almacén no devuelve lo guardado', async () => {
    const { ctx, env } = contexto({ env: ENV_CON_SECRETOS });
    vi.spyOn(ctx.almacen, 'get').mockReturnValue(undefined);
    await expect(ejecutar(ctx, 'migrar', [])).rejects.toThrow(/no se cambió el \.env/);
    expect(env()).toBe(ENV_CON_SECRETOS);
  });

  it('falla sin .env, y con .env sin secretos no hace nada', async () => {
    await expect(ejecutar(contexto().ctx, 'migrar', [])).rejects.toThrow(/No hay .env/);
    const vacio = contexto({ env: 'GATEWAY_PORT=3001\nGITHUB_TOKEN=\n' });
    expect(await ejecutar(vacio.ctx, 'migrar', [])).toBe(0);
    expect(vacio.datos.size).toBe(0);
    await expect(ejecutar(vacio.ctx, 'migrar', ['x'])).rejects.toThrow(ErrorDeUso);
  });
});

describe('ejecutar', () => {
  it('rechaza comandos desconocidos o ausentes', async () => {
    const { ctx } = contexto();
    await expect(ejecutar(ctx, 'otro', [])).rejects.toThrow(/Comando desconocido: otro/);
    await expect(ejecutar(ctx, undefined, [])).rejects.toThrow(/Falta el comando/);
  });
});

describe('texto del .env', () => {
  it('secretosDelEnv ignora los vacíos y lo que no es un secreto', () => {
    expect(secretosDelEnv(ENV_CON_SECRETOS)).toEqual([
      'GITHUB_TOKEN',
      'JIRA_API_TOKEN',
      'INTERNAL_TOKEN',
    ]);
    expect(secretosDelEnv('GITHUB_TOKEN=\nOTRA=x')).toEqual([]);
  });

  it('vaciarEnv respeta export, espacios y el resto de las líneas', () => {
    const texto = 'export GITHUB_TOKEN = abc\n  JIRA_API_TOKEN=def\nGITHUB_TOKEN_X=sigue\n';
    expect(vaciarEnv(texto, ['GITHUB_TOKEN', 'JIRA_API_TOKEN'])).toBe(
      'export GITHUB_TOKEN =\n  JIRA_API_TOKEN=\nGITHUB_TOKEN_X=sigue\n',
    );
  });

  it('activarAlmacen cambia, agrega o crea SECRETS_BACKEND', () => {
    expect(activarAlmacen('A=1\nSECRETS_BACKEND=env\n')).toBe('A=1\nSECRETS_BACKEND=os\n');
    expect(activarAlmacen('A=1\n')).toBe('A=1\nSECRETS_BACKEND=os\n');
    expect(activarAlmacen('A=1')).toBe('A=1\nSECRETS_BACKEND=os\n');
    expect(activarAlmacen('')).toBe('SECRETS_BACKEND=os\n');
  });
});
