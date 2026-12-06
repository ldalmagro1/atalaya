import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { captureJiraFixtures } from './capture.js';

const TOKEN = 'jira_token_SECRETO_DE_PRUEBA_123456';
const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

function options(fetchFn: (url: string, init: RequestInit) => Promise<Response>) {
  const outDir = mkdtempSync(join(tmpdir(), 'atalaya-capture-'));
  dirs.push(outDir);
  return {
    baseUrl: 'https://ejemplo.atlassian.net',
    email: 'persona@ejemplo.test',
    apiToken: TOKEN,
    projectKey: 'DEMO',
    boardId: '1',
    outDir,
    fetchFn,
  };
}

describe('captureJiraFixtures', () => {
  it('guarda cada respuesta en su archivo y el historial de los primeros issues', async () => {
    const fetchFn = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(async (url) =>
      json(
        200,
        url.includes('/search/jql') ? { issues: [{ key: 'DEMO-2' }, { key: 'DEMO-1' }] } : {},
      ),
    );
    const opts = options(fetchFn);
    const written = await captureJiraFixtures(opts);
    expect(written).toEqual([
      'fields.json',
      'statuses.json',
      'boards.json',
      'sprints.json',
      'search.json',
      'changelog-DEMO-2.json',
      'changelog-DEMO-1.json',
    ]);
    expect(readdirSync(opts.outDir).sort()).toEqual([...written].sort());
    // Solo lecturas: el único POST es la búsqueda.
    const posts = fetchFn.mock.calls.filter(([, init]) => init.method === 'POST');
    expect(posts.map(([url]) => url)).toEqual([
      'https://ejemplo.atlassian.net/rest/api/3/search/jql',
    ]);
    for (const name of written)
      expect(readFileSync(join(opts.outDir, name), 'utf8')).not.toContain(TOKEN);
  });

  it('pide solo los campos que lee el adaptador, con los de sprint y puntos de la instancia', async () => {
    const fieldsBody = [
      { id: 'summary', name: 'Summary', custom: false },
      { id: 'customfield_10016', name: 'Story point estimate', custom: true },
      {
        id: 'customfield_10020',
        name: 'Sprint',
        custom: true,
        schema: { custom: 'com.pyxis.greenhopper.jira:gh-sprint' },
      },
      { id: 'customfield_10099', name: 'Cliente', custom: true },
    ];
    const fetchFn = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(async (url) =>
      json(200, url.endsWith('/field') ? fieldsBody : { issues: [] }),
    );
    await captureJiraFixtures(options(fetchFn));
    const search = fetchFn.mock.calls.find(([url]) => url.includes('/search/jql'))!;
    const { fields } = JSON.parse(search[1].body as string) as { fields: string[] };
    expect(fields).not.toContain('*all');
    expect(fields).toEqual(
      expect.arrayContaining(['summary', 'status', 'customfield_10016', 'customfield_10020']),
    );
    expect(fields).not.toContain('customfield_10099');
  });

  it('no usa una clave de issue inesperada ni una URL que no sea de atlassian.net', async () => {
    const dirty = options(async (url) =>
      json(200, url.includes('/search/jql') ? { issues: [{ key: '../../fuera' }] } : []),
    );
    await expect(captureJiraFixtures(dirty)).rejects.toThrow(/clave inesperada/);
    expect(readdirSync(dirty.outDir)).not.toContain('changelog-../../fuera.json');
    const fetchFn = vi.fn();
    const base = options(fetchFn);
    for (const baseUrl of [
      'https://malo.example.com',
      'http://x.atlassian.net',
      'https://x.atlassian.net.evil.com',
    ]) {
      await expect(captureJiraFixtures({ ...base, baseUrl })).rejects.toThrow(
        'La URL de Jira debe tener la forma https://<sitio>.atlassian.net.',
      );
    }
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('un error de Jira no copia el cuerpo ni las credenciales', async () => {
    const opts = options(async () => json(401, { message: TOKEN }));
    const error = (await captureJiraFixtures(opts).catch((e: unknown) => e)) as Error;
    expect(error.message).toBe('Jira respondió 401 en /rest/api/3/field');
    expect(error.message).not.toContain(TOKEN);
  });

  it('rechaza un proyecto o un tablero con formato inválido antes de llamar a Jira', async () => {
    const fetchFn = vi.fn();
    const opts = options(fetchFn);
    await expect(captureJiraFixtures({ ...opts, projectKey: 'demo/../x' })).rejects.toThrow(
      /formato/,
    );
    await expect(captureJiraFixtures({ ...opts, boardId: '0' })).rejects.toThrow(/formato/);
    expect(fetchFn).not.toHaveBeenCalled();
  });
});
