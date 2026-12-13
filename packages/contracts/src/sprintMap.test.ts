import { describe, expect, it } from 'vitest';
import {
  DEFAULT_BOTTLENECK_THRESHOLD,
  DEFAULT_POINTS_SCALE,
  DEFAULT_STALE_AFTER_MINUTES,
  SprintMapSettings,
  SubmitSprintSummaryInput,
} from './sprintMap.js';

describe('SprintMapSettings', () => {
  it('sin valores usa los de por defecto', () => {
    expect(SprintMapSettings.parse({})).toEqual({
      bottleneckThreshold: DEFAULT_BOTTLENECK_THRESHOLD,
      staleAfterMinutes: DEFAULT_STALE_AFTER_MINUTES,
      pointsScale: DEFAULT_POINTS_SCALE,
    });
    expect(DEFAULT_STALE_AFTER_MINUTES).toBe(5);
  });

  it('acepta los límites de staleAfterMinutes y rechaza lo que se sale', () => {
    expect(SprintMapSettings.safeParse({ staleAfterMinutes: 1 }).success).toBe(true);
    expect(SprintMapSettings.safeParse({ staleAfterMinutes: 1440 }).success).toBe(true);
    for (const staleAfterMinutes of [0, 1441, 2.5, -1, '5']) {
      expect(SprintMapSettings.safeParse({ staleAfterMinutes }).success).toBe(false);
    }
  });

  it('no admite campos que no conoce', () => {
    expect(SprintMapSettings.safeParse({ otro: 1 }).success).toBe(false);
  });
});

describe('SubmitSprintSummaryInput', () => {
  const valid = {
    repo: 'ejemplo/repo',
    sprintId: '7',
    summary: 'El sprint busca entregar el mapa.',
    risks: [{ title: 'Cadena larga', detail: 'DEMO-1 bloquea a DEMO-2.', issueKeys: ['DEMO-1'] }],
    suggestions: [],
  };

  it('acepta una entrada válida y recorta los textos', () => {
    const parsed = SubmitSprintSummaryInput.parse({ ...valid, summary: '  Resumen  ' });
    expect(parsed.summary).toBe('Resumen');
  });

  it.each([
    ['repo sin barra', { repo: 'ejemplo' }],
    ['sprint activo en lugar del id', { sprintId: 'active' }],
    ['resumen vacío', { summary: '   ' }],
    ['riesgo sin detalle', { risks: [{ title: 'x', detail: '', issueKeys: [] }] }],
    ['campo desconocido', { progress: '50%' }],
  ])('rechaza %s', (_name, change) => {
    expect(SubmitSprintSummaryInput.safeParse({ ...valid, ...change }).success).toBe(false);
  });
});
