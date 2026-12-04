import { describe, expect, it } from 'vitest';
import { MAX_HISTORY_PULLS, mentionedPulls, relatedHistory, type PastReview } from './history.js';

const past = (prNumber: number, rest: Partial<PastReview> = {}): PastReview => ({
  prNumber,
  createdAt: '2026-01-02 10:00:00',
  files: ['otro.ts'],
  accepted: [{ title: `Hallazgo de ${prNumber}`, file: null }],
  ...rest,
});

const current = (body: string | null = null) => ({
  files: new Set(['src/a.ts']),
  title: 'Cambio',
  body,
});

describe('relatedHistory', () => {
  it('vincula por archivo entregado, por hallazgo sobre un archivo o por mención', () => {
    const reviews = [
      past(1, { files: ['src/a.ts'] }),
      past(2, { accepted: [{ title: 'Sobre a', file: 'src/a.ts' }] }),
      past(3),
      past(4),
    ];
    expect(relatedHistory(reviews, current('sigue a #3')).map((e) => e.prNumber)).toEqual([
      1, 2, 3,
    ]);
  });

  it('junta las revisiones de un mismo PR sin repetir títulos y usa la fecha más reciente', () => {
    const reviews = [
      past(1, { createdAt: '2026-03-01 00:00:00' }),
      past(1, {
        createdAt: '2026-02-01 00:00:00',
        files: ['src/a.ts'],
        accepted: [
          { title: 'Hallazgo de 1', file: null },
          { title: 'Más viejo', file: null },
        ],
      }),
    ];
    expect(relatedHistory(reviews, current())).toEqual([
      { prNumber: 1, date: '2026-03-01', titles: ['Hallazgo de 1', 'Más viejo'] },
    ]);
  });

  it(`corta en ${MAX_HISTORY_PULLS} PRs`, () => {
    const reviews = Array.from({ length: 15 }, (_, i) => past(i + 1, { files: ['src/a.ts'] }));
    expect(relatedHistory(reviews, current())).toHaveLength(MAX_HISTORY_PULLS);
  });
});

describe('mentionedPulls', () => {
  it('toma #N y no confunde otros repos ni anclas', () => {
    expect([...mentionedPulls('Cierra #12, (#13) y ver otro/repo#14, a##15, C#8')]).toEqual([
      12, 13,
    ]);
  });
});
