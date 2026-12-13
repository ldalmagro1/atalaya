import { describe, expect, it } from 'vitest';
import { DEFAULT_TRACE_TEST_GLOBS } from '@atalaya/contracts';
import { matchesAny } from './globs.js';
import { mapLimit } from './limit.js';

describe('matchesAny', () => {
  it.each([
    ['src/login.test.ts', true],
    ['web/src/a.spec.tsx', true],
    ['tests/test_pagos.py', true],
    ['pagos_test.py', true],
    ['src/app.ts', false],
    ['docs/test.md', false],
  ])('los globs por defecto con %s → %s', (path, expected) => {
    expect(matchesAny(path, DEFAULT_TRACE_TEST_GLOBS)).toBe(expected);
  });

  it('sirve para nombres de rama', () => {
    expect(matchesAny('dependabot/npm/x', ['dependabot/**'])).toBe(true);
    expect(matchesAny('feature/DEMO-1', ['dependabot/**', 'release-*'])).toBe(false);
  });
});

describe('mapLimit', () => {
  it('conserva el orden y no pasa del límite en curso', async () => {
    let running = 0;
    let peak = 0;
    const result = await mapLimit([5, 1, 4, 2, 3, 0], 2, async (value) => {
      running += 1;
      peak = Math.max(peak, running);
      await new Promise((done) => setTimeout(done, value));
      running -= 1;
      return value * 10;
    });
    expect(result).toEqual([50, 10, 40, 20, 30, 0]);
    expect(peak).toBe(2);
  });

  it('no empieza más tareas después de un error', async () => {
    const started: number[] = [];
    const run = mapLimit([1, 2, 3, 4, 5, 6], 2, async (value) => {
      started.push(value);
      await new Promise((done) => setTimeout(done, 1));
      if (value === 2) throw new Error('falló');
      return value;
    });
    await expect(run).rejects.toThrow('falló');
    await new Promise((done) => setTimeout(done, 10));
    // 1 y 2 arrancan juntas; 3 arranca cuando termina 1, antes de que falle 2.
    expect(started).toEqual([1, 2, 3]);
  });

  it('acepta una lista vacía', async () => {
    expect(await mapLimit([], 5, async () => 1)).toEqual([]);
  });
});
