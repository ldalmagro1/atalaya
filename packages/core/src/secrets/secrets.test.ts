import { describe, expect, it, vi } from 'vitest';
import {
  createEnvSecretStore,
  createOsSecretStore,
  createSecretStore,
  installationId,
  loadKeyring,
  parseSecretName,
  resolveSecretEnv,
  SECRET_NAMES,
  SecretStoreError,
  type Keyring,
} from '../index.js';

const SENTINEL = 'centinela-ultra-secreta-123456789012345';

/** Doble del almacén del sistema: guarda en memoria, por servicio y nombre. */
function fakeKeyring(options: { failWith?: string } = {}) {
  const data = new Map<string, string>();
  const keyring: Keyring = {
    Entry: class {
      private readonly key: string;
      constructor(service: string, username: string) {
        this.key = `${service}|${username}`;
      }
      private check(): void {
        if (options.failWith) throw new Error(options.failWith);
      }
      getPassword() {
        this.check();
        return data.get(this.key) ?? null;
      }
      setPassword(password: string) {
        this.check();
        data.set(this.key, password);
      }
      deleteCredential() {
        this.check();
        return data.delete(this.key);
      }
    },
  };
  return { keyring, data };
}

describe('lista cerrada de nombres', () => {
  it('acepta los tres secretos', () => {
    for (const name of SECRET_NAMES) expect(parseSecretName(name)).toBe(name);
  });

  it('rechaza un nombre fuera de la lista sin repetirlo', () => {
    for (const name of ['PATH', 'github_token', '', SENTINEL, 42, undefined]) {
      let error: unknown;
      try {
        parseSecretName(name);
      } catch (caught) {
        error = caught;
      }
      expect(error).toBeInstanceOf(SecretStoreError);
      expect((error as Error).message).not.toContain(SENTINEL);
    }
  });

  it('cada backend rechaza un nombre fuera de la lista', () => {
    const { keyring } = fakeKeyring();
    const stores = [
      createEnvSecretStore({}),
      createOsSecretStore({ keyring, installation: 'abc' }),
    ];
    for (const store of stores) {
      expect(() => store.get('OTRO')).toThrow(SecretStoreError);
    }
    const [, os] = stores;
    expect(() => os!.set('OTRO', 'x')).toThrow(SecretStoreError);
    expect(() => os!.delete('OTRO')).toThrow(SecretStoreError);
  });
});

describe('backend env', () => {
  it('lee del entorno y trata lo vacío como ausente', () => {
    const store = createEnvSecretStore({ GITHUB_TOKEN: 'ghp', JIRA_API_TOKEN: '  ' });
    expect(store.get('GITHUB_TOKEN')).toBe('ghp');
    expect(store.get('JIRA_API_TOKEN')).toBeUndefined();
    expect(store.get('INTERNAL_TOKEN')).toBeUndefined();
    expect(store.list()).toEqual(['GITHUB_TOKEN']);
  });

  it('es de solo lectura', () => {
    const store = createEnvSecretStore({});
    expect(() => store.set('GITHUB_TOKEN', 'x')).toThrow(/solo lectura/);
    expect(() => store.delete('GITHUB_TOKEN')).toThrow(/solo lectura/);
  });

  it('usa process.env por defecto', () => {
    vi.stubEnv('GITHUB_TOKEN', SENTINEL);
    try {
      expect(createEnvSecretStore().get('GITHUB_TOKEN')).toBe(SENTINEL);
    } finally {
      vi.unstubAllEnvs();
    }
  });
});

describe('backend os', () => {
  it('guarda, lee, lista y borra', () => {
    const { keyring, data } = fakeKeyring();
    const store = createOsSecretStore({ keyring, installation: 'abc' });
    expect(store.get('GITHUB_TOKEN')).toBeUndefined();
    store.set('GITHUB_TOKEN', SENTINEL);
    expect(store.get('GITHUB_TOKEN')).toBe(SENTINEL);
    expect([...data.keys()]).toEqual(['atalaya/abc|GITHUB_TOKEN']);
    expect(store.list()).toEqual(['GITHUB_TOKEN']);
    expect(JSON.stringify(store.list())).not.toContain(SENTINEL);
    expect(store.delete('GITHUB_TOKEN')).toBe(true);
    expect(store.delete('GITHUB_TOKEN')).toBe(false);
    expect(store.list()).toEqual([]);
  });

  it('no mezcla dos instalaciones', () => {
    const { keyring } = fakeKeyring();
    const a = createOsSecretStore({ keyring, installation: installationId('C:/a') });
    const b = createOsSecretStore({ keyring, installation: installationId('C:/b') });
    a.set('INTERNAL_TOKEN', SENTINEL);
    expect(b.get('INTERNAL_TOKEN')).toBeUndefined();
  });

  it('rechaza un valor vacío', () => {
    const { keyring } = fakeKeyring();
    const store = createOsSecretStore({ keyring, installation: 'abc' });
    expect(() => store.set('GITHUB_TOKEN', '  ')).toThrow(/vacío/);
  });

  it('usa el entorno si falta en el almacén y avisa sin el valor', () => {
    const { keyring } = fakeKeyring();
    const warn = vi.fn();
    const store = createOsSecretStore({
      keyring,
      installation: 'abc',
      env: { GITHUB_TOKEN: SENTINEL, JIRA_API_TOKEN: ' ' },
      warn,
    });
    expect(store.get('GITHUB_TOKEN')).toBe(SENTINEL);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0]![0]).toContain('GITHUB_TOKEN');
    expect(warn.mock.calls[0]![0]).not.toContain(SENTINEL);
    expect(store.get('JIRA_API_TOKEN')).toBeUndefined();
    expect(store.get('INTERNAL_TOKEN')).toBeUndefined();
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('el almacén gana sobre el entorno y sin avisos', () => {
    const { keyring } = fakeKeyring();
    const warn = vi.fn();
    const store = createOsSecretStore({
      keyring,
      installation: 'abc',
      env: { GITHUB_TOKEN: 'del-entorno' },
      warn,
    });
    store.set('GITHUB_TOKEN', SENTINEL);
    expect(store.get('GITHUB_TOKEN')).toBe(SENTINEL);
    expect(warn).not.toHaveBeenCalled();
  });

  it('funciona sin aviso configurado', () => {
    const { keyring } = fakeKeyring();
    const store = createOsSecretStore({ keyring, installation: 'abc', env: { GITHUB_TOKEN: 'x' } });
    expect(store.get('GITHUB_TOKEN')).toBe('x');
  });

  it('un fallo del módulo nativo no filtra su mensaje', () => {
    const { keyring } = fakeKeyring({ failWith: `detalle interno ${SENTINEL}` });
    const store = createOsSecretStore({ keyring, installation: 'abc' });
    const attempts = [
      () => store.get('GITHUB_TOKEN'),
      () => store.set('GITHUB_TOKEN', 'x'),
      () => store.delete('GITHUB_TOKEN'),
      () => store.list(),
    ];
    for (const attempt of attempts) {
      let error: unknown;
      try {
        attempt();
      } catch (caught) {
        error = caught;
      }
      expect(error).toBeInstanceOf(SecretStoreError);
      expect((error as Error).message).not.toContain(SENTINEL);
    }
  });
});

describe('installationId', () => {
  it('es estable, corto y no distingue mayúsculas ni barras', () => {
    expect(installationId('C:\\Atalaya')).toBe(installationId('c:/atalaya'));
    expect(installationId('C:\\Atalaya')).toMatch(/^[0-9a-f]{12}$/);
    expect(installationId('C:\\Atalaya')).not.toBe(installationId('C:\\Otra'));
  });
});

describe('createSecretStore', () => {
  it('usa env por defecto y con la variable vacía', async () => {
    const env = { GITHUB_TOKEN: SENTINEL };
    for (const backend of [undefined, '', '  ']) {
      const store = await createSecretStore({
        root: 'C:/a',
        env: backend === undefined ? env : { ...env, SECRETS_BACKEND: backend },
      });
      expect(store.get('GITHUB_TOKEN')).toBe(SENTINEL);
    }
  });

  it('rechaza un backend desconocido sin repetirlo', async () => {
    await expect(
      createSecretStore({ root: 'C:/a', env: { SECRETS_BACKEND: SENTINEL } }),
    ).rejects.toThrow(/^Configuración inválida \(SECRETS_BACKEND: debe ser env, os o machine\)$/);
  });

  it('con os usa el almacén y el entorno como respaldo', async () => {
    const { keyring } = fakeKeyring();
    const warn = vi.fn();
    const store = await createSecretStore({
      root: 'C:/a',
      env: { SECRETS_BACKEND: 'os', JIRA_API_TOKEN: SENTINEL },
      keyring,
      warn,
    });
    store.set('GITHUB_TOKEN', 'ghp');
    expect(store.get('GITHUB_TOKEN')).toBe('ghp');
    expect(store.get('JIRA_API_TOKEN')).toBe(SENTINEL);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('con os avisa por la salida de errores si no se da un aviso propio', async () => {
    const { keyring } = fakeKeyring();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const store = await createSecretStore({
        root: 'C:/a',
        env: { SECRETS_BACKEND: 'os', GITHUB_TOKEN: SENTINEL },
        keyring,
      });
      store.get('GITHUB_TOKEN');
      expect(warn).toHaveBeenCalledTimes(1);
      expect(String(warn.mock.calls[0]![0])).not.toContain(SENTINEL);
    } finally {
      warn.mockRestore();
    }
  });
});

describe('loadKeyring', () => {
  it('carga el módulo nativo sin tocar el almacén', async () => {
    const keyring = await loadKeyring();
    expect(typeof keyring.Entry).toBe('function');
  });
});

describe('resolveSecretEnv', () => {
  const all = {
    SECRETS_BACKEND: 'os',
    PORT_X: '1',
    GITHUB_TOKEN: 'del-entorno-gh',
    JIRA_API_TOKEN: 'del-entorno-jira',
    INTERNAL_TOKEN: 'del-entorno-interno',
  };

  it('cada servicio recibe solo sus secretos, tomados del almacén', async () => {
    const { keyring } = fakeKeyring();
    const seed = await createSecretStore({ root: 'C:/a', env: all, keyring, warn: () => {} });
    seed.set('GITHUB_TOKEN', 'gh-almacen');
    seed.set('INTERNAL_TOKEN', 'interno-almacen');
    seed.set('JIRA_API_TOKEN', 'jira-almacen');

    const reviewer = await resolveSecretEnv(['INTERNAL_TOKEN', 'GITHUB_TOKEN'], {
      root: 'C:/a',
      env: all,
      keyring,
    });
    expect(reviewer['INTERNAL_TOKEN']).toBe('interno-almacen');
    expect(reviewer['GITHUB_TOKEN']).toBe('gh-almacen');
    expect(reviewer).not.toHaveProperty('JIRA_API_TOKEN');
    expect(reviewer['PORT_X']).toBe('1');

    const gateway = await resolveSecretEnv(SECRET_NAMES, { root: 'C:/a', env: all, keyring });
    expect(gateway['JIRA_API_TOKEN']).toBe('jira-almacen');
  });

  it('no toca el entorno recibido y omite lo que falta', async () => {
    const { keyring } = fakeKeyring();
    const env = { SECRETS_BACKEND: 'os' };
    const resolved = await resolveSecretEnv(['GITHUB_TOKEN'], { root: 'C:/a', env, keyring });
    expect(resolved).not.toHaveProperty('GITHUB_TOKEN');
    expect(env).toEqual({ SECRETS_BACKEND: 'os' });
  });

  it('con env deja los secretos pedidos como hoy y quita los demás', async () => {
    const resolved = await resolveSecretEnv(['GITHUB_TOKEN'], {
      root: 'C:/a',
      env: { GITHUB_TOKEN: 'gh', JIRA_API_TOKEN: 'jira', OTRA: 'x' },
    });
    expect(resolved).toEqual({ GITHUB_TOKEN: 'gh', OTRA: 'x' });
  });

  it('usa process.env si no se le pasa entorno y rechaza nombres ajenos', async () => {
    vi.stubEnv('GITHUB_TOKEN', SENTINEL);
    try {
      const resolved = await resolveSecretEnv(['GITHUB_TOKEN'], { root: 'C:/a' });
      expect(resolved['GITHUB_TOKEN']).toBe(SENTINEL);
      await expect(resolveSecretEnv(['PATH' as never], { root: 'C:/a' })).rejects.toBeInstanceOf(
        SecretStoreError,
      );
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
