import { describe, expect, it } from 'vitest';
import { ROWS, story } from './fixtures.test-data';
import {
  ALL,
  NO_EPIC,
  NO_FILTERS,
  NO_SPRINT,
  filterRows,
  isFiltered,
  paginate,
  rowLabel,
  rowTitle,
} from './view';

const commits = {
  id: 'commits',
  status: 'orphan_code',
  issue: null,
  refs: [{ type: 'commit', id: 'a', url: 'u', label: 'x', locations: [] }],
} as never;

describe('vista de la matriz', () => {
  it('nombra las filas que no son User Stories', () => {
    expect(rowTitle(commits, 'main')).toBe('1 commit suelto en main');
    expect(rowTitle(commits, null)).toBe('1 commit suelto en la rama base');
    expect(rowLabel(commits)).toBe('commits sueltos');
    expect(rowLabel(ROWS[11]!)).toBe('PR #50');
    expect(rowTitle(ROWS[11]!, 'main')).toBe('Ajustar el CI');
    expect(rowTitle({ id: 'x', status: 'orphan_code', issue: null, refs: [] }, null)).toBe('x');
  });

  it('isFiltered detecta cualquier filtro activo', () => {
    expect(isFiltered(NO_FILTERS)).toBe(false);
    expect(isFiltered({ ...NO_FILTERS, q: ' a ' })).toBe(true);
    expect(isFiltered({ ...NO_FILTERS, gaps: true })).toBe(true);
    expect(isFiltered({ ...NO_FILTERS, epic: 'E' })).toBe(true);
  });

  it('filtra por épica, por sprint y por huecos', () => {
    const rows = [
      story('D-1', 'covered'),
      story('D-2', 'covered', [], { epic: null, sprintIds: [] }),
    ];
    const run = (change: object, gaps?: Set<string>) =>
      filterRows(rows, { ...NO_FILTERS, ...change }, [], 'main', gaps).map((r) => r.id);
    expect(run({ epic: 'DEMO-100' })).toEqual(['D-1']);
    expect(run({ epic: NO_EPIC })).toEqual(['D-2']);
    expect(run({ sprint: '7' })).toEqual(['D-1']);
    expect(run({ sprint: NO_SPRINT })).toEqual(['D-2']);
    expect(run({ gaps: true }, new Set(['D-2']))).toEqual(['D-2']);
    expect(run({ status: ALL, q: 'historia d-2' })).toEqual(['D-2']);
  });

  it('paginate sin filas dice «0 filas» y limita la página pedida', () => {
    expect(paginate([], 1).text).toBe('0 filas');
    expect(paginate(ROWS, 99).text).toBe('Mostrando 11–12 de 12 filas');
    expect(paginate(ROWS, 0).text).toBe('Mostrando 1–10 de 12 filas');
  });
});
