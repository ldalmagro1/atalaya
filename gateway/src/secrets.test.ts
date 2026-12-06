import { createOsSecretStore, installationId, resolveSecretEnv, type Keyring } from '@atalaya/core';
import { describe, expect, it } from 'vitest';
import { REPO_ROOT, loadConfig } from './config.js';

const INTERNO = 'i'.repeat(40);
const GITHUB = 'ghp_centinela-del-almacen-gateway';
const JIRA = 'centinela-jira-del-almacen';

/** Doble del almacén del sistema, ya cargado con los tres secretos. */
function almacenCargado(): Keyring {
  const datos = new Map<string, string>();
  const keyring: Keyring = {
    Entry: class {
      constructor(
        private readonly servicio: string,
        private readonly usuario: string,
      ) {}
      getPassword() {
        return datos.get(`${this.servicio}|${this.usuario}`) ?? null;
      }
      setPassword(valor: string) {
        datos.set(`${this.servicio}|${this.usuario}`, valor);
      }
      deleteCredential() {
        return datos.delete(`${this.servicio}|${this.usuario}`);
      }
    },
  };
  return keyring;
}

describe('secretos del gateway (ATAL-94)', () => {
  it('con el backend os toma sus tres secretos del almacén y no del entorno', async () => {
    const keyring = almacenCargado();
    const env = {
      SECRETS_BACKEND: 'os',
      JIRA_BASE_URL: 'https://sitio.atlassian.net',
      JIRA_EMAIL: 'a@b.c',
    };
    const almacen = createOsSecretStore({ keyring, installation: installationId(REPO_ROOT) });
    almacen.set('INTERNAL_TOKEN', INTERNO);
    almacen.set('GITHUB_TOKEN', GITHUB);
    almacen.set('JIRA_API_TOKEN', JIRA);

    const config = loadConfig(
      await resolveSecretEnv(['INTERNAL_TOKEN', 'GITHUB_TOKEN', 'JIRA_API_TOKEN'], {
        root: REPO_ROOT,
        env,
        keyring,
      }),
    );
    expect(config.internalToken).toBe(INTERNO);
    expect(config.githubToken).toBe(GITHUB);
    expect(config.jira?.apiToken).toBe(JIRA);
  });

  it('con el backend env queda igual que antes', async () => {
    const env = { INTERNAL_TOKEN: INTERNO, GITHUB_TOKEN: GITHUB };
    const config = loadConfig(
      await resolveSecretEnv(['INTERNAL_TOKEN', 'GITHUB_TOKEN', 'JIRA_API_TOKEN'], {
        root: REPO_ROOT,
        env,
      }),
    );
    expect(config).toEqual(loadConfig(env));
  });

  it('un backend inválido o un almacén vacío hacen fallar el arranque con un error claro', async () => {
    await expect(
      resolveSecretEnv(['INTERNAL_TOKEN'], { root: REPO_ROOT, env: { SECRETS_BACKEND: 'nube' } }),
    ).rejects.toThrow(/SECRETS_BACKEND/);
    const vacio = await resolveSecretEnv(['INTERNAL_TOKEN'], {
      root: REPO_ROOT,
      env: { SECRETS_BACKEND: 'os' },
      keyring: almacenCargado(),
    });
    expect(() => loadConfig(vacio)).toThrow(/INTERNAL_TOKEN: es obligatorio/);
  });
});
