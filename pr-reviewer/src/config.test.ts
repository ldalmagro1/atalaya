import { existsSync } from 'node:fs';
import { isAbsolute } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadConfig, loadEnvFile } from './config.js';

vi.mock('node:fs', () => ({ existsSync: vi.fn() }));

const TOKEN = 'a'.repeat(32);

describe('loadConfig', () => {
  it('valida y devuelve la configuración con la ruta de la base absoluta', () => {
    const config = loadConfig({
      PR_REVIEWER_PORT: '3101',
      INTERNAL_TOKEN: TOKEN,
      DB_PATH: './data/atalaya.db',
    });
    expect(config.port).toBe(3101);
    expect(config.internalToken).toBe(TOKEN);
    expect(isAbsolute(config.dbPath)).toBe(true);
  });

  it('usa ./data/atalaya.db si falta DB_PATH', () => {
    const config = loadConfig({ PR_REVIEWER_PORT: '3101', INTERNAL_TOKEN: TOKEN });
    expect(config.dbPath.replace(/\\/g, '/')).toMatch(/\/data\/atalaya\.db$/);
  });

  it('usa los valores por defecto del gateway y de los límites, y queda sin token', () => {
    const config = loadConfig({
      PR_REVIEWER_PORT: '3101',
      INTERNAL_TOKEN: TOKEN,
      GITHUB_TOKEN: '  ',
    });
    expect(config.gatewayUrl).toBe('http://127.0.0.1:3001');
    expect(config.githubToken).toBeNull();
    expect(config.maxFileChars).toBe(30_000);
  });

  it('lee el puerto del gateway, el token de GitHub y MAX_FILE_CHARS', () => {
    const config = loadConfig({
      PR_REVIEWER_PORT: '3101',
      INTERNAL_TOKEN: TOKEN,
      GATEWAY_PORT: '4001',
      GITHUB_TOKEN: ' token-de-ejemplo ',
      MAX_FILE_CHARS: '500',
    });
    expect(config.gatewayUrl).toBe('http://127.0.0.1:4001');
    expect(config.githubToken).toBe('token-de-ejemplo');
    expect(config.maxFileChars).toBe(500);
  });

  it('usa los valores por defecto de MAX_INPUT_CHARS y WEB_BASE_URL, también si está vacía', () => {
    const config = loadConfig({
      PR_REVIEWER_PORT: '3101',
      INTERNAL_TOKEN: TOKEN,
      WEB_BASE_URL: '',
    });
    expect(config.warnInputChars).toBe(300_000);
    expect(config.webBaseUrl).toBe('http://127.0.0.1:5173');
  });

  it('lee MAX_INPUT_CHARS y WEB_BASE_URL', () => {
    const config = loadConfig({
      PR_REVIEWER_PORT: '3101',
      INTERNAL_TOKEN: TOKEN,
      MAX_INPUT_CHARS: '1000',
      WEB_BASE_URL: 'https://atalaya.ejemplo.test',
    });
    expect(config.warnInputChars).toBe(1000);
    expect(config.webBaseUrl).toBe('https://atalaya.ejemplo.test');
  });

  it.each(['ftp://x', 'atalaya.test', 'http://x/', 'http://x?a=1', 'http://x#a', 'http://a b'])(
    'rechaza WEB_BASE_URL=%j',
    (value) => {
      expect(() =>
        loadConfig({ PR_REVIEWER_PORT: '3101', INTERNAL_TOKEN: TOKEN, WEB_BASE_URL: value }),
      ).toThrow(/WEB_BASE_URL/);
    },
  );

  it.each(['0', '-1', 'mucho', ''])('rechaza MAX_FILE_CHARS=%j', (value) => {
    expect(() =>
      loadConfig({ PR_REVIEWER_PORT: '3101', INTERNAL_TOKEN: TOKEN, MAX_FILE_CHARS: value }),
    ).toThrow(/MAX_FILE_CHARS/);
  });

  it('falla si faltan variables o son inválidas, sin mostrar sus valores', () => {
    expect(() => loadConfig({})).toThrow(/PR_REVIEWER_PORT/);
    expect(() => loadConfig({ PR_REVIEWER_PORT: '3101', INTERNAL_TOKEN: 'corto-secreto' })).toThrow(
      /INTERNAL_TOKEN/,
    );
    try {
      loadConfig({ PR_REVIEWER_PORT: '3101', INTERNAL_TOKEN: 'corto-secreto' });
    } catch (error) {
      expect(String(error)).not.toContain('corto-secreto');
    }
    expect(() => loadConfig({ PR_REVIEWER_PORT: '99999', INTERNAL_TOKEN: TOKEN })).toThrow(
      /PR_REVIEWER_PORT/,
    );
  });
});

describe('loadEnvFile', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it.each([
    [true, 1],
    [false, 0],
  ])('con .env presente: %s, lo carga %i veces', (exists, times) => {
    vi.mocked(existsSync).mockReturnValue(exists);
    const load = vi.spyOn(process, 'loadEnvFile').mockImplementation(() => {});
    loadEnvFile();
    expect(load).toHaveBeenCalledTimes(times);
  });
});
