import { describe, expect, it } from 'vitest';
import { isIgnored, type FilterableFile } from './filters.js';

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
