import { describe, expect, it } from 'vitest';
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
