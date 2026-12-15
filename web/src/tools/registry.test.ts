import { afterEach, describe, expect, it, vi } from 'vitest';
import { webTools } from './registry';

const duplicates = (ids: string[]) => ids.filter((id, index) => ids.indexOf(id) !== index);

describe('registro de herramientas', () => {
  it('no repite ningún toolId', () => {
    expect(duplicates(webTools.map((tool) => tool.toolId))).toEqual([]);
  });

  it('no repite ids de pestaña entre herramientas', () => {
    expect(duplicates(webTools.flatMap((tool) => tool.repoTabs ?? []).map((t) => t.id))).toEqual(
      [],
    );
  });

  it('el control detecta un id repetido', () => {
    expect(duplicates(['a', 'b', 'a'])).toEqual(['a']);
  });
});

describe('herramientas ocultas en producción', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it('la matriz de trazabilidad se ve en desarrollo', async () => {
    vi.stubEnv('DEV', true);
    vi.resetModules();
    const registry = await import('./registry');
    expect(registry.isHidden('trace_matrix')).toBe(false);
    expect(registry.webTools.map((tool) => tool.toolId)).toContain('trace_matrix');
  });

  it('la matriz de trazabilidad no se registra ni se muestra en producción', async () => {
    vi.stubEnv('DEV', false);
    vi.resetModules();
    const registry = await import('./registry');
    expect(registry.isHidden('trace_matrix')).toBe(true);
    expect(registry.isHidden('pr_reviewer')).toBe(false);
    expect(registry.webTools.map((tool) => tool.toolId)).not.toContain('trace_matrix');
  });
});
