import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadConfig, REPO_ROOT } from './config.js';

const base = { INTERNAL_TOKEN: 'x'.repeat(32) };

describe('config de la matriz', () => {
  it('tiene valores por defecto y arranca sin token de GitHub', () => {
    expect(loadConfig(base)).toEqual({
      port: 3104,
      internalToken: 'x'.repeat(32),
      dbPath: resolve(REPO_ROOT, 'data', 'atalaya.db'),
      gatewayUrl: 'http://127.0.0.1:3001',
      githubToken: null,
      jiraApiToken: null,
      jiraMaxPages: 20,
      jiraCacheTtlSeconds: 300,
    });
  });

  it('arma las credenciales del token de API solo si están las tres', () => {
    const jira = {
      JIRA_BASE_URL: 'https://ejemplo.atlassian.net/',
      JIRA_EMAIL: 'ana@example.com',
      JIRA_API_TOKEN: 'token-de-ejemplo',
    };
    expect(loadConfig({ ...base, ...jira }).jiraApiToken).toEqual({
      baseUrl: 'https://ejemplo.atlassian.net',
      email: 'ana@example.com',
      apiToken: 'token-de-ejemplo',
    });
    expect(loadConfig({ ...base, ...jira, JIRA_EMAIL: ' ' }).jiraApiToken).toBeNull();
    expect(() => loadConfig({ ...base, JIRA_BASE_URL: 'http://otro.sitio' })).toThrow(
      'JIRA_BASE_URL',
    );
  });

  it('lee el puerto, el gateway y el token de GitHub', () => {
    expect(
      loadConfig({
        ...base,
        TRACE_MATRIX_PORT: '4104',
        GATEWAY_PORT: '4001',
        GITHUB_TOKEN: ' token-de-ejemplo ',
      }),
    ).toMatchObject({
      port: 4104,
      gatewayUrl: 'http://127.0.0.1:4001',
      githubToken: 'token-de-ejemplo',
    });
    expect(loadConfig({ ...base, GITHUB_TOKEN: '  ' }).githubToken).toBeNull();
  });

  it('nombra la variable inválida sin mostrar su valor', () => {
    expect(() => loadConfig({ ...base, TRACE_MATRIX_PORT: '99999' })).toThrow(/TRACE_MATRIX_PORT/);
    expect(() => loadConfig({ INTERNAL_TOKEN: 'corto' })).toThrow(/INTERNAL_TOKEN/);
    expect(() => loadConfig({ INTERNAL_TOKEN: 'corto' })).not.toThrow(/corto/);
  });
});
