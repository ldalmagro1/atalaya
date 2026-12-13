import { describe, expect, it } from 'vitest';
import { compareIssueSets } from './compare.js';

const issue = (key: string, title: string | null = `Historia ${key}`) => ({ key, title });

describe('comparación del conjunto de historias', () => {
  it('sin cambios', () => {
    const saved = [issue('DEMO-1'), issue('DEMO-2')];
    expect(compareIssueSets(saved, [issue('DEMO-2'), issue('DEMO-1')])).toEqual({
      changed: false,
      added: [],
      removed: [],
    });
  });

  it('una historia agregada', () => {
    const result = compareIssueSets([issue('DEMO-1')], [issue('DEMO-1'), issue('DEMO-3')]);
    expect(result).toEqual({ changed: true, added: [issue('DEMO-3')], removed: [] });
  });

  it('una historia quitada conserva el título guardado', () => {
    const result = compareIssueSets([issue('DEMO-1'), issue('DEMO-2', 'Vieja')], [issue('DEMO-1')]);
    expect(result).toEqual({ changed: true, added: [], removed: [issue('DEMO-2', 'Vieja')] });
  });

  it('agregadas y quitadas a la vez, en orden de clave', () => {
    const result = compareIssueSets(
      [issue('DEMO-10'), issue('DEMO-2')],
      [issue('DEMO-11'), issue('DEMO-3'), issue('DEMO-10')],
    );
    expect(result.added.map((item) => item.key)).toEqual(['DEMO-3', 'DEMO-11']);
    expect(result.removed.map((item) => item.key)).toEqual(['DEMO-2']);
  });

  it('un título cambiado no es un cambio del sprint', () => {
    expect(compareIssueSets([issue('DEMO-1')], [issue('DEMO-1', 'Otro título')]).changed).toBe(
      false,
    );
  });
});
