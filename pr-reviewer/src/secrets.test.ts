import { createOsSecretStore, installationId, resolveSecretEnv, type Keyring } from '@atalaya/core';
import { describe, expect, it } from 'vitest';
import { REPO_ROOT, loadConfig } from './config.js';

const INTERNO = 'i'.repeat(40);
const GITHUB = 'ghp_centinela-del-almacen-revisor';
const JIRA = 'centinela-jira-que-el-revisor-no-ve';

function almacenFalso(): Keyring {
  const datos = new Map<string, string>();
  return {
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
}

describe('secretos del revisor (ATAL-94)', () => {
  it('con el backend os recibe solo INTERNAL_TOKEN y GITHUB_TOKEN', async () => {
    const keyring = almacenFalso();
    const almacen = createOsSecretStore({ keyring, installation: installationId(REPO_ROOT) });
    almacen.set('INTERNAL_TOKEN', INTERNO);
    almacen.set('GITHUB_TOKEN', GITHUB);
    almacen.set('JIRA_API_TOKEN', JIRA);

    const env = await resolveSecretEnv(['INTERNAL_TOKEN', 'GITHUB_TOKEN'], {
      root: REPO_ROOT,
      env: { SECRETS_BACKEND: 'os', PR_REVIEWER_PORT: '3101' },
      keyring,
    });
    expect(env).not.toHaveProperty('JIRA_API_TOKEN');
    expect(JSON.stringify(env)).not.toContain(JIRA);
    const config = loadConfig(env);
    expect(config.internalToken).toBe(INTERNO);
    expect(config.githubToken).toBe(GITHUB);
  });

  it('con el backend env queda igual que antes', async () => {
    const env = { PR_REVIEWER_PORT: '3101', INTERNAL_TOKEN: INTERNO, GITHUB_TOKEN: GITHUB };
    const resuelto = await resolveSecretEnv(['INTERNAL_TOKEN', 'GITHUB_TOKEN'], {
      root: REPO_ROOT,
      env,
    });
    expect(loadConfig(resuelto)).toEqual(loadConfig(env));
  });
});
