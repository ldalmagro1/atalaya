import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { defaultJiraConfig, defaultRepoConfig } from '@atalaya/contracts';
import { AppError } from '../lib/errors.js';
import { SECRET_NAMES } from '../secrets/names.js';
import { JIRA_READ_SCOPES, JIRA_WRITE_SCOPES, requiredScopes } from './auth.js';
import { createJiraProvider, type JiraFetch } from './client.js';

const config = { ...defaultRepoConfig(), jira: defaultJiraConfig('DEMO') };

function provider(fetchFn: JiraFetch, scopes: readonly string[] = JIRA_WRITE_SCOPES) {
  const refresh = vi.fn().mockResolvedValue('nuevo');
  const jira = createJiraProvider({
    baseUrl: 'https://ejemplo.atlassian.net',
    fetchFn,
    oauth: {
      cloudId: 'nube',
      accessToken: () => Promise.resolve('viejo'),
      refresh,
      scopes: () => [...JIRA_READ_SCOPES, ...scopes],
    },
  });
  return { jira, refresh };
}

const respond = (status: number, body = '{}') =>
  vi.fn<JiraFetch>().mockImplementation(async () => new Response(body, { status }));

describe('JiraProvider con OAuth', () => {
  it('dos 401 seguidos piden reconectar tras renovar una sola vez', async () => {
    const fetchFn = respond(401);
    const { jira, refresh } = provider(fetchFn);
    await expect(jira.getProject('DEMO')).rejects.toMatchObject({ code: 'JIRA_AUTH' });
    expect(refresh).toHaveBeenCalledExactlyOnceWith('viejo');
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });

  it('un 401 por permiso no renueva y nombra el permiso', async () => {
    const { jira, refresh } = provider(
      respond(401, '{"message":"Unauthorized; scope does not match"}'),
    );
    await expect(jira.getProject('DEMO')).rejects.toMatchObject({
      code: 'JIRA_SCOPE_MISSING',
      message: expect.stringContaining('read:jira-work'),
    });
    expect(refresh).not.toHaveBeenCalled();
  });

  it('una escritura sin permiso no sale y no queda «sin confirmar»', async () => {
    const fetchFn = respond(204);
    const { jira } = provider(fetchFn, []);
    await expect(jira.moveIssuesToBacklog(config, ['DEMO-1'])).rejects.toMatchObject({
      code: 'JIRA_SCOPE_MISSING',
      message: expect.stringContaining('write:board-scope:jira-software'),
    });
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('una escritura rechazada por autorización conserva su error', async () => {
    const { jira } = provider(respond(401));
    await expect(jira.moveIssuesToBacklog(config, ['DEMO-1'])).rejects.toMatchObject({
      code: 'JIRA_AUTH',
    });
  });

  it.each([
    ['al pedir el token', 'accessToken'],
    ['al renovarlo tras un 401', 'refresh'],
  ] as const)('una escritura con Atlassian caído %s no queda «sin confirmar»', async (_, step) => {
    const down = () => Promise.reject(new AppError('JIRA_UNAVAILABLE', 'Sin respuesta.', 502));
    const jira = createJiraProvider({
      baseUrl: 'https://ejemplo.atlassian.net',
      fetchFn: respond(401),
      oauth: {
        cloudId: 'nube',
        accessToken: () => Promise.resolve('viejo'),
        refresh: down,
        scopes: () => [...JIRA_READ_SCOPES, ...JIRA_WRITE_SCOPES],
        ...(step === 'accessToken' ? { accessToken: down } : {}),
      },
    });
    await expect(jira.moveIssuesToBacklog(config, ['DEMO-1'])).rejects.toMatchObject({
      code: 'JIRA_UNAVAILABLE',
    });
  });

  it.each([
    ['GET', '/rest/api/3/issue/DEMO-1', ['read:jira-work']],
    ['POST', '/rest/api/3/search/jql', ['read:jira-work']],
    ['PUT', '/rest/api/3/issue/DEMO-1', ['write:jira-work']],
    ['GET', '/rest/agile/1.0/board?x=1', ['read:board-scope:jira-software', 'read:project:jira']],
    ['GET', '/rest/agile/1.0/board/3/sprint?x=1', ['read:sprint:jira-software']],
    ['POST', '/rest/agile/1.0/sprint/9/issue', ['write:sprint:jira-software']],
    ['POST', '/rest/agile/1.0/backlog/issue', ['write:board-scope:jira-software']],
  ])('%s %s exige %j', (method, path, scopes) => {
    expect(requiredScopes(method, path)).toEqual(scopes);
  });
});

describe('lista de secretos', () => {
  it('tareas.ps1 admite los mismos nombres que el almacén', () => {
    const script = readFileSync(
      resolve(import.meta.dirname, '../../../../scripts/windows/tareas.ps1'),
      'utf8',
    );
    const set = /\[ValidateSet\(([^)]*)\)\]\s*\[string\]\$Secreto/.exec(script)?.[1] ?? '';
    const names = [...set.matchAll(/'([A-Z_]+)'/g)].map((match) => match[1]);
    expect(names.sort()).toEqual([...SECRET_NAMES].sort());
  });
});
