import { afterEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { runCoreMigrations } from '../db/core-migrations.js';
import { openDatabase, type Db } from '../db/open.js';
import { JiraCache } from './cache.js';

const dbs: Db[] = [];
afterEach(() => {
  for (const db of dbs.splice(0)) db.close();
});

function newCache() {
  const db = openDatabase({ path: ':memory:' });
  dbs.push(db);
  runCoreMigrations(db);
  return { db, cache: new JiraCache(db) };
}

const Payload = z.object({ n: z.number() });
const AT = '2026-01-01T00:00:00.000Z';

describe('JiraCache', () => {
  it('guarda y lee un valor por scope y clave, y lo reemplaza', () => {
    const { cache } = newCache();
    cache.write('s/DEMO', 'a', { n: 1 }, AT);
    expect(cache.read('s/DEMO', 'a', Payload)).toEqual({ payload: { n: 1 }, fetchedAt: AT });
    cache.write('s/DEMO', 'a', { n: 2 }, '2026-01-02T00:00:00.000Z');
    expect(cache.read('s/DEMO', 'a', Payload)).toEqual({
      payload: { n: 2 },
      fetchedAt: '2026-01-02T00:00:00.000Z',
    });
    expect(cache.read('s/OTRO', 'a', Payload)).toBeNull();
    expect(cache.read('s/DEMO', 'b', Payload)).toBeNull();
  });

  it('una entrada que no cumple el schema o no es JSON cuenta como no cacheada', () => {
    const { db, cache } = newCache();
    cache.write('s/DEMO', 'a', { n: 'texto' }, AT);
    expect(cache.read('s/DEMO', 'a', Payload)).toBeNull();
    db.prepare(
      "INSERT INTO core_jira_cache (scope, cache_key, payload_json, fetched_at) VALUES ('s/DEMO', 'roto', '{no', ?)",
    ).run(AT);
    expect(cache.read('s/DEMO', 'roto', Payload)).toBeNull();
  });

  it('prune borra lo pedido antes de la fecha, salvo las claves con el prefijo a conservar', () => {
    const { cache } = newCache();
    cache.write('s/DEMO', 'issue:A-1', { n: 1 }, '2026-01-01T00:00:00.000Z');
    cache.write('s/OTRO', 'issue:B-1', { n: 1 }, '2026-01-02T00:00:00.000Z');
    cache.write('s/DEMO', 'sprint-history:1', { n: 1 }, '2026-01-01T00:00:00.000Z');
    cache.write('s/DEMO', 'issue:A-2', { n: 1 }, '2026-03-01T00:00:00.000Z');
    expect(cache.prune('2026-02-01T00:00:00.000Z', 'sprint-history:')).toBe(2);
    expect(cache.read('s/DEMO', 'issue:A-1', Payload)).toBeNull();
    expect(cache.read('s/OTRO', 'issue:B-1', Payload)).toBeNull();
    expect(cache.read('s/DEMO', 'sprint-history:1', Payload)).not.toBeNull();
    expect(cache.read('s/DEMO', 'issue:A-2', Payload)).not.toBeNull();
  });

  it('delete borra una entrada y clear las del scope con ese prefijo, sin comodines', () => {
    const { cache } = newCache();
    for (const key of ['issue:A-1', 'issue:A-2', 'issue_X', 'sprints:all']) {
      cache.write('s/DEMO', key, { n: 1 }, AT);
    }
    cache.write('s/OTRO', 'issue:A-1', { n: 1 }, AT);
    cache.delete('s/DEMO', 'issue:A-2');
    expect(cache.read('s/DEMO', 'issue:A-2', Payload)).toBeNull();
    // `_` no es un comodín: `issue_` no alcanza a `issue:A-1`.
    expect(cache.clear('s/DEMO', 'issue_')).toBe(1);
    expect(cache.clear('s/DEMO', 'issue:')).toBe(1);
    expect(cache.read('s/OTRO', 'issue:A-1', Payload)).not.toBeNull();
    expect(cache.clear('s/DEMO')).toBe(1);
  });
});
