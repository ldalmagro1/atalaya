import { afterEach, describe, expect, it } from 'vitest';
import { openDatabase, type Db } from '@atalaya/core';
import { migrate } from '../db.js';
import { SummaryStore } from './store.js';

const opened: Db[] = [];
afterEach(() => {
  for (const db of opened.splice(0)) db.close();
});

function store() {
  const db = openDatabase({ path: ':memory:' });
  opened.push(db);
  migrate(db);
  return { db, summaries: new SummaryStore(db) };
}

const SUMMARY = {
  repo: 'Ejemplo/Repo',
  sprintId: '7',
  sprintName: 'Sprint 7',
  createdAt: '2026-12-13T12:00:00.000Z',
  reportedModel: null,
  summary: 'Resumen.',
  risks: [{ title: 'Riesgo', detail: 'Detalle.', issueKeys: ['DEMO-1'] }],
  suggestions: [],
  issues: [{ key: 'DEMO-1', title: 'Historia DEMO-1' }],
};

describe('SummaryStore', () => {
  it('devuelve el último resumen del sprint', () => {
    const { summaries } = store();
    summaries.create(SUMMARY);
    const id = summaries.create({ ...SUMMARY, summary: 'Otro.' });
    expect(summaries.latest('ejemplo/repo', '7')).toMatchObject({ id, summary: 'Otro.' });
    expect(summaries.latest('ejemplo/repo', '8')).toBeNull();
  });

  it.each([
    ['risks_json', JSON.stringify([{ title: 'Sin detalle', issueKeys: [] }])],
    ['issues_json', JSON.stringify([{ title: 'Sin clave' }])],
    ['suggestions_json', '{roto'],
  ])('con %s de otra forma devuelve null en lugar de fallar', (column, value) => {
    const { db, summaries } = store();
    summaries.create(SUMMARY);
    db.prepare(`UPDATE sprintmap_summaries SET ${column} = ?`).run(value);
    expect(summaries.latest('ejemplo/repo', '7')).toBeNull();
  });
});
