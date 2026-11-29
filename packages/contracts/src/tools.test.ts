import { describe, expect, it } from 'vitest';
import { defaultRepoConfig } from './repoConfig.js';
import { RepoDetail, RepoDetailView, SettingsValidationResult, ToolManifest } from './tools.js';

const manifest = {
  id: 'pr_reviewer',
  name: 'Revisor',
  description: 'Revisa pull requests.',
  version: '1.0.0',
  defaultSettings: { contextMd: '' },
};

describe('ToolManifest', () => {
  it('acepta un manifiesto completo', () => {
    expect(ToolManifest.parse(manifest)).toEqual(manifest);
  });

  it.each([
    ['un id con guion', { ...manifest, id: 'pr-reviewer' }],
    ['sin defaultSettings', { ...manifest, defaultSettings: undefined }],
    ['defaultSettings que no es un objeto', { ...manifest, defaultSettings: 'x' }],
  ])('rechaza %s', (_caso, value) => {
    expect(ToolManifest.safeParse(value).success).toBe(false);
  });
});

describe('SettingsValidationResult', () => {
  it('distingue el resultado válido del inválido', () => {
    expect(SettingsValidationResult.safeParse({ ok: true, settings: {} }).success).toBe(true);
    expect(
      SettingsValidationResult.safeParse({ ok: false, errors: [{ path: 'a', message: 'm' }] })
        .success,
    ).toBe(true);
    expect(SettingsValidationResult.safeParse({ ok: true }).success).toBe(false);
    expect(SettingsValidationResult.safeParse({ ok: false }).success).toBe(false);
  });
});

describe('RepoDetailView', () => {
  const repo = {
    id: 1,
    owner: 'octo',
    name: 'demo',
    config: defaultRepoConfig(),
    createdAt: '2026-01-01 00:00:00',
    updatedAt: '2026-01-01 00:00:00',
  };

  it('admite el detalle sin toolsResolved, que RepoDetail exige', () => {
    expect(RepoDetailView.safeParse(repo).success).toBe(true);
    expect(RepoDetail.safeParse(repo).success).toBe(false);
  });

  it('valida toolsResolved cuando viene', () => {
    expect(RepoDetailView.safeParse({ ...repo, toolsResolved: { x: 1 } }).success).toBe(false);
  });
});
