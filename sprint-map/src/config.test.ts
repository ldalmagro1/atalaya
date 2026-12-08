import { describe, expect, it } from 'vitest';
import { loadConfig } from './config.js';

const base = { INTERNAL_TOKEN: 'x'.repeat(32) };

describe('config del mapa', () => {
  it('tiene valores por defecto y funciona sin Jira', () => {
    expect(loadConfig(base)).toMatchObject({
      port: 3106,
      gatewayUrl: 'http://127.0.0.1:3001',
      jiraApiToken: null,
      jiraMaxPages: 20,
    });
  });

  it('usa el token de API solo con las tres variables', () => {
    const jira = {
      JIRA_BASE_URL: 'https://ejemplo.atlassian.net/',
      JIRA_EMAIL: 'demo@example.com',
      JIRA_API_TOKEN: 'valor-de-prueba',
    };
    expect(loadConfig({ ...base, ...jira }).jiraApiToken?.baseUrl).toBe(
      'https://ejemplo.atlassian.net',
    );
    expect(loadConfig({ ...base, ...jira, JIRA_EMAIL: '' }).jiraApiToken).toBeNull();
  });

  it('nombra la variable inválida sin mostrar su valor', () => {
    expect(() => loadConfig({ ...base, JIRA_BASE_URL: 'http://otro.test' })).toThrow(
      /JIRA_BASE_URL/,
    );
    expect(() => loadConfig({ INTERNAL_TOKEN: 'corto' })).toThrow(/INTERNAL_TOKEN/);
    expect(() => loadConfig({ INTERNAL_TOKEN: 'corto' })).not.toThrow(/corto/);
  });
});
