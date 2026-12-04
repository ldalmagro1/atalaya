import { describe, expect, it } from 'vitest';
import { BulkFindingsBody, PublishBody, ReviewOutput, UpdateFindingBody } from './review.js';

describe('ReviewOutput', () => {
  const output = { summary: 'Resumen de ejemplo.', risk: 'low', findings: [] };

  it('admite una revisión sin hallazgos y rechaza más de 30', () => {
    expect(ReviewOutput.safeParse(output).success).toBe(true);
    const finding = {
      severity: 'nit',
      category: 'other',
      file: null,
      line_start: null,
      line_end: null,
      title: 'Título',
      explanation: 'Explicación larga.',
      suggestion: null,
      confidence: 'low',
      evidence: null,
    };
    expect(ReviewOutput.safeParse({ ...output, findings: Array(31).fill(finding) }).success).toBe(
      false,
    );
  });
});

describe('cuerpos de la API de borradores', () => {
  it('UpdateFindingBody exige algún cambio y no admite otros campos', () => {
    expect(UpdateFindingBody.safeParse({ suggestion: null }).success).toBe(true);
    expect(UpdateFindingBody.safeParse({}).success).toBe(false);
    expect(UpdateFindingBody.safeParse({ title: 'ok si', file: 'x' }).success).toBe(false);
  });

  it('BulkFindingsBody exige al menos un id', () => {
    expect(BulkFindingsBody.safeParse({ ids: [], status: 'accepted' }).success).toBe(false);
    expect(BulkFindingsBody.safeParse({ ids: [1], status: 'accepted' }).success).toBe(true);
  });
});

describe('PublishBody', () => {
  it('exige un previewHash de SHA-256 y no admite otros campos, como un event', () => {
    const previewHash = 'a'.repeat(64);
    expect(PublishBody.safeParse({ previewHash }).success).toBe(true);
    expect(PublishBody.safeParse({ previewHash: 'abc' }).success).toBe(false);
    expect(PublishBody.safeParse({ previewHash, event: 'OTRO' }).success).toBe(false);
  });
});
