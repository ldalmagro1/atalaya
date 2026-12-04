import { describe, expect, it, vi } from 'vitest';
import {
  TRUNCATION_MARK,
  loadFileContents,
  truncate,
  type LoadFileContentsOptions,
} from './contents.js';

const REF = { owner: 'acme', name: 'api' };
const SHA = 'a'.repeat(40);
const modified = (filename: string) => ({ filename, status: 'modified' as const });

const load = (
  read: (path: string) => string | null,
  files: LoadFileContentsOptions['files'],
  maxChars = 100,
) => {
  const getFileContent = vi.fn<LoadFileContentsOptions['provider']['getFileContent']>(
    async (_ref, path) => read(path),
  );
  const result = loadFileContents({
    provider: { getFileContent },
    ref: REF,
    headSha: SHA,
    files,
    maxChars,
  });
  return { getFileContent, result };
};

describe('truncate', () => {
  it('no toca un contenido que entra justo', () => {
    expect(truncate('abcde', 5)).toBe('abcde');
  });

  it('corta en el máximo y agrega la marca', () => {
    expect(truncate('abcdef', 5)).toBe(`abcde\n${TRUNCATION_MARK}`);
    expect(TRUNCATION_MARK).toBe('[... truncado ...]');
  });

  it('no parte un par sustituto', () => {
    expect(truncate('ab😀cd', 3)).toBe(`ab\n${TRUNCATION_MARK}`);
  });
});

describe('loadFileContents', () => {
  it('lee cada archivo en el sha de la rama y trunca al máximo', async () => {
    const { getFileContent, result } = load(() => 'x'.repeat(20), [modified('src/a.ts')], 8);
    expect(await result).toEqual([
      { filename: 'src/a.ts', content: `xxxxxxxx\n${TRUNCATION_MARK}` },
    ]);
    expect(getFileContent).toHaveBeenCalledWith(REF, 'src/a.ts', SHA);
  });

  it('no pide el contenido de un archivo borrado', async () => {
    const { getFileContent, result } = load(
      () => 'x',
      [{ filename: 'src/a.ts', status: 'removed' }],
    );
    expect(await result).toEqual([{ filename: 'src/a.ts', content: null }]);
    expect(getFileContent).not.toHaveBeenCalled();
  });

  it('deja sin contenido un binario o un archivo ilegible', async () => {
    const { result } = load(
      (path) => (path === 'logo.png' ? 'PNG\0\0' : null),
      [modified('logo.png'), modified('submodulo')],
    );
    expect(await result).toEqual([
      { filename: 'logo.png', content: null },
      { filename: 'submodulo', content: null },
    ]);
  });

  it('conserva el orden y no supera cinco lecturas a la vez', async () => {
    let active = 0;
    let peak = 0;
    const files = Array.from({ length: 12 }, (_, i) => modified(`f${i}.ts`));
    const contents = await loadFileContents({
      provider: {
        getFileContent: async (_ref, path) => {
          active += 1;
          peak = Math.max(peak, active);
          await new Promise((resolve) => setImmediate(resolve));
          active -= 1;
          return path;
        },
      },
      ref: REF,
      headSha: SHA,
      files,
      maxChars: 100,
    });
    expect(contents.map((c) => c.content)).toEqual(files.map((f) => f.filename));
    expect(peak).toBe(5);
  });
});
