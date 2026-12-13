import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPO_ROOT, loadConfig } from './config.js';

const TOKEN = 'a'.repeat(32);

describe('loadConfig', () => {
  it('aplica los valores por defecto y resuelve DB_PATH desde la raíz del repo', () => {
    const config = loadConfig({ INTERNAL_TOKEN: TOKEN });
    expect(config.port).toBe(3001);
    expect(config.toolPorts).toEqual({ pr_reviewer: 3101, sprint_map: 3106, trace_matrix: 3104 });
    expect(config.dbPath).toBe(resolve(REPO_ROOT, './data/atalaya.db'));
  });

  it('lee los puertos y la base del entorno', () => {
    const config = loadConfig({
      INTERNAL_TOKEN: TOKEN,
      GATEWAY_PORT: '4000',
      PR_REVIEWER_PORT: '4100',
      TRACE_MATRIX_PORT: '4104',
      DB_PATH: './otra/base.db',
    });
    expect(config.port).toBe(4000);
    expect(config.toolPorts.pr_reviewer).toBe(4100);
    expect(config.toolPorts.trace_matrix).toBe(4104);
    expect(config.dbPath).toBe(resolve(REPO_ROOT, './otra/base.db'));
  });

  it('falla con un error claro sin INTERNAL_TOKEN', () => {
    expect(() => loadConfig({})).toThrow(/INTERNAL_TOKEN: es obligatorio/);
  });

  it('falla con un INTERNAL_TOKEN corto sin mostrar su valor', () => {
    const short = 'secreto-corto';
    let message = '';
    try {
      loadConfig({ INTERNAL_TOKEN: short });
    } catch (error) {
      message = error instanceof Error ? error.message : '';
    }
    expect(message).toMatch(/INTERNAL_TOKEN: debe tener al menos 32 caracteres/);
    expect(message).not.toContain(short);
  });

  it('rechaza puertos inválidos', () => {
    expect(() => loadConfig({ INTERNAL_TOKEN: TOKEN, GATEWAY_PORT: '0' })).toThrow(/GATEWAY_PORT/);
    expect(() => loadConfig({ INTERNAL_TOKEN: TOKEN, PR_REVIEWER_PORT: 'abc' })).toThrow(
      /PR_REVIEWER_PORT/,
    );
  });

  it('sirve la web compilada solo con SERVE_WEB=1', () => {
    expect(loadConfig({ INTERNAL_TOKEN: TOKEN }).webDir).toBeNull();
    expect(loadConfig({ INTERNAL_TOKEN: TOKEN, SERVE_WEB: '0' }).webDir).toBeNull();
    expect(loadConfig({ INTERNAL_TOKEN: TOKEN, SERVE_WEB: '1' }).webDir).toBe(
      resolve(REPO_ROOT, 'web', 'dist'),
    );
    expect(() => loadConfig({ INTERNAL_TOKEN: TOKEN, SERVE_WEB: 'si' })).toThrow(/SERVE_WEB/);
  });

  it('devuelve un objeto inmutable', () => {
    const config = loadConfig({ INTERNAL_TOKEN: TOKEN });
    expect(Object.isFrozen(config)).toBe(true);
    expect(Object.isFrozen(config.toolPorts)).toBe(true);
  });

  it('no lee variables de otras herramientas', () => {
    const config = loadConfig({ INTERNAL_TOKEN: TOKEN, OTRA_HERRAMIENTA_KEY: 'valor-ajeno' });
    expect(JSON.stringify(config)).not.toContain('valor-ajeno');
  });

  it('WEB_BASE_URL solo se valida con Jira OAuth, y avisa si falta una de sus variables', () => {
    const env = { INTERNAL_TOKEN: TOKEN, WEB_BASE_URL: 'http://127.0.0.1:3001/' };
    expect(loadConfig(env)).toMatchObject({ jiraOAuth: null, jiraOAuthIncomplete: false });
    expect(loadConfig({ ...env, JIRA_OAUTH_CLIENT_ID: 'id' }).jiraOAuthIncomplete).toBe(true);
    expect(() =>
      loadConfig({ ...env, JIRA_OAUTH_CLIENT_ID: 'id', JIRA_OAUTH_CLIENT_SECRET: 'secreto' }),
    ).toThrow(/WEB_BASE_URL: no debe terminar/);
  });

  describe('Access', () => {
    const accessEnv = {
      INTERNAL_TOKEN: TOKEN,
      ACCESS_TEAM_DOMAIN: 'equipo-falso.cloudflareaccess.com',
      ACCESS_AUD: 'f'.repeat(64),
      PUBLIC_HOSTNAME: 'atalaya.ejemplo.test',
    };

    it('sin las variables (o vacías), access es null', () => {
      expect(loadConfig({ INTERNAL_TOKEN: TOKEN }).access).toBeNull();
      expect(
        loadConfig({ ...accessEnv, ACCESS_TEAM_DOMAIN: '', ACCESS_AUD: ' ', PUBLIC_HOSTNAME: '' })
          .access,
      ).toBeNull();
    });

    it('con las dos, las lee en un objeto inmutable', () => {
      const { access } = loadConfig(accessEnv);
      expect(access).toEqual({
        publicHostname: 'atalaya.ejemplo.test',
        teamDomain: 'equipo-falso.cloudflareaccess.com',
        audience: 'f'.repeat(64),
        mcpAudience: null,
        allowedEmail: null,
      });
      expect(Object.isFrozen(access)).toBe(true);
    });

    it.each(['ACCESS_TEAM_DOMAIN', 'ACCESS_AUD'])('no arranca si falta %s', (name) => {
      expect(() => loadConfig({ ...accessEnv, [name]: undefined })).toThrow(/las dos o ninguna/);
    });

    it('exige PUBLIC_HOSTNAME con Access y no arranca sin él, diciendo qué falta', () => {
      expect(() => loadConfig({ ...accessEnv, PUBLIC_HOSTNAME: undefined })).toThrow(
        /PUBLIC_HOSTNAME: es obligatorio con ACCESS_TEAM_DOMAIN y ACCESS_AUD/,
      );
      expect(() =>
        loadConfig({ INTERNAL_TOKEN: TOKEN, PUBLIC_HOSTNAME: 'a.ejemplo.test' }),
      ).toThrow(/PUBLIC_HOSTNAME: exige/);
    });

    it('normaliza el dominio a minúsculas y rechaza uno mal formado', () => {
      const env = { ...accessEnv, PUBLIC_HOSTNAME: ' Atalaya.Ejemplo.Test ' };
      expect(loadConfig(env).access?.publicHostname).toBe('atalaya.ejemplo.test');
      for (const value of ['https://atalaya.ejemplo.test', 'sin-punto', 'a b.ejemplo.test']) {
        expect(() => loadConfig({ ...accessEnv, PUBLIC_HOSTNAME: value })).toThrow(
          /PUBLIC_HOSTNAME/,
        );
      }
    });

    it('lee el correo autorizado y exige las otras dos', () => {
      const email = 'persona@ejemplo.test';
      const { access } = loadConfig({ ...accessEnv, ACCESS_ALLOWED_EMAIL: ` ${email} ` });
      expect(access?.allowedEmail).toBe(email);
      expect(() => loadConfig({ INTERNAL_TOKEN: TOKEN, ACCESS_ALLOWED_EMAIL: email })).toThrow(
        /ACCESS_ALLOWED_EMAIL: exige/,
      );
    });

    it('rechaza un correo mal formado sin mostrarlo', () => {
      let message = '';
      try {
        loadConfig({ ...accessEnv, ACCESS_ALLOWED_EMAIL: 'no-es-un-correo' });
      } catch (error) {
        message = error instanceof Error ? error.message : '';
      }
      expect(message).toContain('ACCESS_ALLOWED_EMAIL');
      expect(message).not.toContain('no-es-un-correo');
    });

    it('lee la audiencia del MCP por HTTP', () => {
      const { access } = loadConfig({ ...accessEnv, ACCESS_MCP_AUD: 'e'.repeat(64) });
      expect(access?.mcpAudience).toBe('e'.repeat(64));
    });

    it('rechaza ACCESS_MCP_AUD sin las otras dos', () => {
      expect(() => loadConfig({ INTERNAL_TOKEN: TOKEN, ACCESS_MCP_AUD: 'e'.repeat(64) })).toThrow(
        /ACCESS_MCP_AUD: exige/,
      );
    });

    it('rechaza una ACCESS_MCP_AUD igual a ACCESS_AUD o mal formada, sin mostrarla', () => {
      for (const value of [accessEnv.ACCESS_AUD, 'valor corto']) {
        let message = '';
        try {
          loadConfig({ ...accessEnv, ACCESS_MCP_AUD: value });
        } catch (error) {
          message = error instanceof Error ? error.message : '';
        }
        expect(message).toContain('ACCESS_MCP_AUD');
        expect(message).not.toContain(value);
      }
    });

    it.each([
      ['ACCESS_TEAM_DOMAIN', 'https://equipo-falso.cloudflareaccess.com'],
      ['ACCESS_TEAM_DOMAIN', 'sitio-ajeno.example'],
      // Un punto sin escapar en la expresión regular dejaría pasar estos dos.
      ['ACCESS_TEAM_DOMAIN', 'sitio-ajeno/cloudflareaccess.com'],
      ['ACCESS_TEAM_DOMAIN', 'equipo-falso.cloudflareaccess-com'],
      ['ACCESS_AUD', 'valor corto'],
    ])('rechaza %s inválida sin mostrar su valor', (name, value) => {
      let message = '';
      try {
        loadConfig({ ...accessEnv, [name]: value });
      } catch (error) {
        message = error instanceof Error ? error.message : '';
      }
      expect(message).toContain(name);
      expect(message).not.toContain(value);
    });
  });

  describe('Jira', () => {
    const jiraEnv = {
      INTERNAL_TOKEN: TOKEN,
      JIRA_BASE_URL: 'https://ejemplo.atlassian.net/',
      JIRA_EMAIL: 'persona@ejemplo.test',
      JIRA_API_TOKEN: 'jira-token-de-prueba',
    };

    it('sin variables de Jira, jira es null', () => {
      expect(loadConfig({ INTERNAL_TOKEN: TOKEN }).jira).toBeNull();
      expect(loadConfig({ ...jiraEnv, JIRA_BASE_URL: '', JIRA_EMAIL: ' ' }).jira).toBeNull();
    });

    it('con las tres variables, las lee y quita la barra final', () => {
      expect(loadConfig(jiraEnv).jira).toEqual({
        baseUrl: 'https://ejemplo.atlassian.net',
        email: 'persona@ejemplo.test',
        apiToken: 'jira-token-de-prueba',
        maxPages: 20,
        cacheTtlSeconds: 300,
      });
    });

    it('JIRA_CACHE_TTL_SECONDS fija el vencimiento de la caché (300 por defecto) y rechaza inválidos', () => {
      expect(loadConfig(jiraEnv).jira?.cacheTtlSeconds).toBe(300);
      expect(loadConfig({ ...jiraEnv, JIRA_CACHE_TTL_SECONDS: '60' }).jira?.cacheTtlSeconds).toBe(
        60,
      );
      expect(() => loadConfig({ ...jiraEnv, JIRA_CACHE_TTL_SECONDS: '0' })).toThrow(
        /JIRA_CACHE_TTL_SECONDS/,
      );
    });

    it('JIRA_MAX_PAGES fija el tope de páginas y rechaza valores inválidos', () => {
      expect(loadConfig({ ...jiraEnv, JIRA_MAX_PAGES: '5' }).jira?.maxPages).toBe(5);
      expect(() => loadConfig({ ...jiraEnv, JIRA_MAX_PAGES: '0' })).toThrow(/JIRA_MAX_PAGES/);
    });

    it('si falta alguna de las tres, jira es null', () => {
      expect(loadConfig({ ...jiraEnv, JIRA_API_TOKEN: undefined }).jira).toBeNull();
    });

    it('rechaza una JIRA_BASE_URL con otra forma sin mostrar su valor', () => {
      const bad = 'http://otro-sitio.test/secreto';
      let message = '';
      try {
        loadConfig({ ...jiraEnv, JIRA_BASE_URL: bad });
      } catch (error) {
        message = error instanceof Error ? error.message : '';
      }
      expect(message).toMatch(/JIRA_BASE_URL/);
      expect(message).not.toContain(bad);
    });
  });

  describe('valores propios de la instalación', () => {
    it('por defecto: orígenes de desarrollo, sin repositorio de actualización y a las 04:00', () => {
      const config = loadConfig({ INTERNAL_TOKEN: TOKEN });
      expect(config.allowedOrigins).toEqual(['http://127.0.0.1:5173', 'http://localhost:5173']);
      expect(config.updateRepo).toBeNull();
      expect(config.updateTime).toBe('04:00');
    });

    it('lee ALLOWED_ORIGINS, UPDATE_REPO y UPDATE_TIME', () => {
      const config = loadConfig({
        INTERNAL_TOKEN: TOKEN,
        ALLOWED_ORIGINS: 'https://uno.ejemplo.test, http://127.0.0.1:5199',
        UPDATE_REPO: 'organizacion/proyecto',
        UPDATE_TIME: '23:30',
      });
      expect(config.allowedOrigins).toEqual(['https://uno.ejemplo.test', 'http://127.0.0.1:5199']);
      expect(config.updateRepo).toEqual({ owner: 'organizacion', name: 'proyecto' });
      expect(config.updateTime).toBe('23:30');
    });

    it.each([
      ['ALLOWED_ORIGINS', 'https://uno.ejemplo.test/ruta'],
      ['ALLOWED_ORIGINS', 'uno.ejemplo.test'],
      ['UPDATE_REPO', 'sin-barra'],
      ['UPDATE_TIME', '25:00'],
      ['UPDATE_TIME', '4:00'],
    ])('rechaza %s con «%s», nombrando la variable', (name, value) => {
      expect(() => loadConfig({ INTERNAL_TOKEN: TOKEN, [name]: value })).toThrow(
        new RegExp(`${name}:`),
      );
    });

    it('las variables vacías cuentan como no definidas', () => {
      const config = loadConfig({
        INTERNAL_TOKEN: TOKEN,
        ALLOWED_ORIGINS: '',
        UPDATE_REPO: ' ',
        UPDATE_TIME: '',
      });
      expect(config.allowedOrigins).toHaveLength(2);
      expect(config.updateRepo).toBeNull();
      expect(config.updateTime).toBe('04:00');
    });
  });
});
