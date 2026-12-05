import { describe, expect, it } from 'vitest';
import { isIgnored, isLeftOutForNoDiff, type FilterableFile } from './filters.js';

const file = (filename: string, rest: Partial<FilterableFile> = {}): FilterableFile => ({
  filename,
  status: 'modified',
  patch: '@@ -1 +1 @@\n-a\n+b',
  ...rest,
});

describe('isIgnored', () => {
  it('deja marcado un archivo de código con diff', () => {
    expect(isIgnored(file('src/pagos/cobro.ts'))).toBe(false);
  });

  it.each([null, ''])('ignora un archivo sin diff (%j)', (patch) => {
    expect(isIgnored(file('src/a.ts', { patch }))).toBe(true);
  });

  it('ignora un archivo borrado aunque tenga diff', () => {
    expect(isIgnored(file('src/a.ts', { status: 'removed' }))).toBe(true);
  });

  it.each([
    'package-lock.json',
    'yarn.lock',
    'pnpm-lock.yaml',
    'poetry.lock',
    'Cargo.lock',
    'go.sum',
    'servicios/api/package-lock.json',
  ])('ignora el lockfile %s', (name) => {
    expect(isIgnored(file(name))).toBe(true);
  });

  it.each(['web/app.min.js', 'estilos.min.css', 'APP.MIN.JS'])(
    'ignora el minificado %s',
    (name) => {
      expect(isIgnored(file(name))).toBe(true);
    },
  );

  it.each(['app.js.map', 'estilos.css.MAP'])('ignora el mapa %s', (name) => {
    expect(isIgnored(file(name))).toBe(true);
  });

  it.each(['dist', 'build', 'node_modules', 'vendor', '.next', 'coverage'])(
    'ignora lo que está en %s/, a cualquier profundidad',
    (dir) => {
      expect(isIgnored(file(`${dir}/a.js`))).toBe(true);
      expect(isIgnored(file(`paquetes/web/${dir}/sub/a.js`))).toBe(true);
    },
  );

  it.each([
    'logo.png',
    'foto.JPG',
    'foto.jpeg',
    'anim.gif',
    'banner.webp',
    'banner.avif',
    'mapa.bmp',
    'favicon.ico',
    'escaneo.tif',
    'escaneo.tiff',
    'foto.heic',
    'icono.svg',
    'letra.woff',
    'letra.woff2',
    'letra.ttf',
    'letra.otf',
    'letra.eot',
  ])('ignora la imagen o fuente %s', (name) => {
    expect(isIgnored(file(name))).toBe(true);
  });

  it.each(['README.md', 'CLAUDE.md', 'docs/DECISIONES.MD', 'web/guia.mdx', 'notas.markdown'])(
    'ignora el Markdown %s',
    (name) => {
      expect(isIgnored(file(name))).toBe(true);
    },
  );

  it.each([
    'src/build.ts',
    'src/distancia/a.ts',
    'src/map.ts',
    'src/admin.js',
    'docs/package-lock.json.txt',
    'dist',
  ])('no confunde %s con una regla', (name) => {
    expect(isIgnored(file(name))).toBe(false);
  });
});

describe('isLeftOutForNoDiff', () => {
  const noDiff = (filename: string, rest: object = {}) => ({
    ...file(filename, { patch: null }),
    additions: 0,
    deletions: 0,
    ...rest,
  });

  it.each([
    noDiff('src/enorme.ts', { additions: 20_000 }),
    noDiff('datos.bin', { status: 'added' }),
    noDiff('src/movido.ts', { status: 'renamed', additions: 4_000 }),
  ])('avisa de $filename', (entry) => {
    expect(isLeftOutForNoDiff(entry)).toBe(true);
  });

  it.each([
    noDiff('src/borrado.ts', { status: 'removed' }),
    noDiff('logo.png'),
    noDiff('letra.woff2'),
    noDiff('package-lock.json'),
    noDiff('app.min.js'),
    noDiff('app.js.map'),
    noDiff('dist/a.js'),
    noDiff('NOTAS.md'),
    noDiff('src/renombrado.ts', { status: 'renamed' }),
    noDiff('src/copiado.ts', { status: 'copied' }),
  ])('no avisa de $filename', (entry) => {
    expect(isLeftOutForNoDiff(entry)).toBe(false);
  });

  it('no avisa de un archivo con diff', () => {
    expect(isLeftOutForNoDiff({ ...file('src/a.ts'), additions: 1, deletions: 1 })).toBe(false);
  });
});
