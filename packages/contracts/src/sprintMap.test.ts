import { describe, expect, it } from 'vitest';
import {
  DEFAULT_BOTTLENECK_THRESHOLD,
  DEFAULT_STALE_AFTER_MINUTES,
  SprintMapSettings,
} from './sprintMap.js';

describe('SprintMapSettings', () => {
  it('sin valores usa los de por defecto', () => {
    expect(SprintMapSettings.parse({})).toEqual({
      bottleneckThreshold: DEFAULT_BOTTLENECK_THRESHOLD,
      staleAfterMinutes: DEFAULT_STALE_AFTER_MINUTES,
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
