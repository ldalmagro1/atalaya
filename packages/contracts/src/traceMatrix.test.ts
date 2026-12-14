import { describe, expect, it } from 'vitest';
import {
  DEFAULT_TRACE_TEST_GLOBS,
  TraceMatrixSettings,
  TraceScanRequest,
  TraceScan,
  TraceScanSummary,
  TraceMatrix,
  TraceMatrixRequest,
} from './traceMatrix.js';

describe('TraceMatrixSettings', () => {
  it('completa los valores por defecto', () => {
    expect(TraceMatrixSettings.parse({})).toEqual({
      testGlobs: DEFAULT_TRACE_TEST_GLOBS,
      baseBranch: null,
      ignoreBranches: [],
    });
  });

  it('acepta una configuración propia', () => {
    const settings = { testGlobs: ['e2e/**'], baseBranch: 'develop', ignoreBranches: ['bot/**'] };
    expect(TraceMatrixSettings.parse(settings)).toEqual(settings);
  });

  it.each([
    { testGlobs: [] },
    { testGlobs: [' '] },
    { baseBranch: '' },
    { ignoreBranches: ['x'.repeat(201)] },
    { otra: true },
  ])('rechaza %j', (settings) => {
    expect(TraceMatrixSettings.safeParse(settings).success).toBe(false);
  });
});

describe('TraceScanRequest', () => {
  it('pide el repositorio y nada más', () => {
    expect(TraceScanRequest.safeParse({ repo: 'acme/api' }).success).toBe(true);
    expect(TraceScanRequest.safeParse({ repo: 'acme/api', x: 1 }).success).toBe(false);
  });
});

describe('TraceScanSummary', () => {
  it('valida el resumen de un escaneo', () => {
    const summary = {
      scanId: 1,
      repo: 'acme/api',
      baseBranch: 'main',
      headSha: 'a'.repeat(40),
      scannedAt: '2026-12-13T15:00:00.000Z',
      refs: { branch: 1, commit: 2, pull_request: 0, test: 3 },
      issues: 4,
      similarRefs: 0,
      testFiles: 2,
      warnings: ['TREE_TRUNCATED'],
    };
    expect(TraceScanSummary.parse(summary)).toEqual(summary);
    expect(TraceScanSummary.safeParse({ ...summary, warnings: ['OTRO'] }).success).toBe(false);
  });
});

describe('TraceScan', () => {
  const base = { scanId: 1, repo: 'acme/api', startedAt: '2026-12-13T15:00:00.000Z' };

  it('valida un escaneo en curso, uno fallido y uno terminado', () => {
    expect(TraceScan.parse({ ...base, status: 'running' })).toEqual({ ...base, status: 'running' });
    const failed = {
      ...base,
      status: 'failed',
      finishedAt: '2026-12-13T15:00:05.000Z',
      error: { code: 'SCAN_INTERRUPTED', message: 'x' },
    };
    expect(TraceScan.parse(failed)).toEqual(failed);
    expect(TraceScan.safeParse({ ...base, status: 'done' }).success).toBe(false);
  });

  it('no acepta un estado desconocido', () => {
    expect(TraceScan.safeParse({ ...base, status: 'queued' }).success).toBe(false);
  });
});

describe('TraceMatrixRequest', () => {
  it('admite un alcance por tipo y sprint', () => {
    const request = {
      repo: 'acme/api',
      scope: { types: ['story', 'bug'], sprintId: '5' },
      refresh: true,
    };
    expect(TraceMatrixRequest.parse(request)).toEqual(request);
  });

  it.each([{ types: [] }, { types: ['otro'] }, { sprintId: 'activo' }, { x: 1 }])(
    'rechaza el alcance %#',
    (scope) => {
      expect(TraceMatrixRequest.safeParse({ repo: 'acme/api', scope }).success).toBe(false);
    },
  );
});

describe('TraceMatrix', () => {
  const base = {
    matrixId: 1,
    repo: 'acme/api',
    startedAt: '2026-12-13T15:00:00.000Z',
    scope: { types: ['story'], sprintId: null },
  };

  it('una terminada necesita cobertura, filas y hallazgos', () => {
    expect(TraceMatrix.parse({ ...base, status: 'running' })).toEqual({
      ...base,
      status: 'running',
    });
    expect(TraceMatrix.safeParse({ ...base, status: 'done' }).success).toBe(false);
  });
});
