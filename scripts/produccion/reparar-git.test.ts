import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { volverAtras, type Git } from './reparar-git.ts';

let raiz: string;
let git: Git;
let anterior: string;
let avisos: string[];
const avisar = (mensaje: string) => void avisos.push(mensaje);

const escribir = (nombre: string, texto: string) => writeFileSync(join(raiz, nombre), texto);
const confirmar = (mensaje: string) => {
  git('add', '-A');
  git('commit', '--quiet', '-m', mensaje);
  return git('rev-parse', 'HEAD');
};

beforeEach(() => {
  raiz = mkdtempSync(join(tmpdir(), 'atalaya-git-'));
  avisos = [];
  git = (...args) =>
    execFileSync(
      'git',
      [
        '-c',
        'user.name=Test',
        '-c',
        'user.email=test@example.com',
        '-c',
        'commit.gpgsign=false',
        ...args,
      ],
      { cwd: raiz, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
    ).trim();
  git('init', '--quiet', '--initial-branch=main');
  escribir('a.txt', 'uno\n');
  anterior = confirmar('anterior');
  escribir('a.txt', 'dos\n');
  escribir('nuevo.txt', 'solo en la nueva\n');
  confirmar('nuevo');
});

afterEach(() => rmSync(raiz, { recursive: true, force: true }));

/** Lo que deja un corte: el archivo existe, con el largo de antes, pero lleno de ceros. */
const llenarDeCeros = (ruta: string) => {
  const archivo = join(raiz, '.git', ruta);
  writeFileSync(archivo, Buffer.alloc(readFileSync(archivo).length));
};

describe('volverAtras', () => {
  it('sin daño, vuelve con reset --keep y no avisa', () => {
    volverAtras(git, raiz, anterior, avisar);
    expect(git('rev-parse', 'HEAD')).toBe(anterior);
    expect(git('status', '--porcelain')).toBe('');
    expect(avisos).toEqual([]);
  });

  it('repara un índice lleno de ceros', () => {
    llenarDeCeros('index');
    expect(() => git('status')).toThrow();

    volverAtras(git, raiz, anterior, avisar);

    expect(git('rev-parse', 'HEAD')).toBe(anterior);
    expect(git('status', '--porcelain')).toBe('');
    expect(existsSync(join(raiz, 'nuevo.txt'))).toBe(false);
    expect(readFileSync(join(raiz, 'a.txt'), 'utf8').trim()).toBe('uno');
    expect(existsSync(join(raiz, '.git', 'index.danado'))).toBe(true);
    expect(avisos.join('\n')).toContain('dañado');
  });

  it('repara la referencia de la rama llena de ceros y deja el clon limpio', () => {
    llenarDeCeros('refs/heads/main');
    expect(() => git('rev-parse', 'HEAD')).toThrow();
    // Restos de un checkout cortado: un archivo sin seguir y otro cambiado.
    escribir('resto.txt', 'a medias\n');
    escribir('a.txt', 'roto\n');

    volverAtras(git, raiz, anterior, avisar);

    expect(git('rev-parse', 'HEAD')).toBe(anterior);
    expect(git('rev-parse', '--abbrev-ref', 'HEAD')).toBe('main');
    expect(git('status', '--porcelain')).toBe('');
    expect(existsSync(join(raiz, 'resto.txt'))).toBe(false);
    // La copia dañada no queda como una rama más.
    expect(git('branch', '--format=%(refname:short)')).toBe('main');
    expect(existsSync(join(raiz, '.git', 'refs-heads-main.danado'))).toBe(true);
  });

  it('repara las dos cosas a la vez, como en la caída real', () => {
    llenarDeCeros('index');
    llenarDeCeros('refs/heads/main');

    volverAtras(git, raiz, anterior, avisar);

    expect(git('rev-parse', 'HEAD')).toBe(anterior);
    expect(git('status', '--porcelain')).toBe('');
  });

  it('con un fallo que no es daño (cambios locales), lo relanza y no borra nada', () => {
    // a.txt cambia entre las dos versiones: volver pisaría este cambio local.
    escribir('a.txt', 'cambio mio\n');

    expect(() => volverAtras(git, raiz, anterior, avisar)).toThrow();
    expect(readFileSync(join(raiz, 'a.txt'), 'utf8')).toBe('cambio mio\n');
    expect(avisos).toEqual([]);
  });

  it('si el commit no está en el clon, no reinventa nada y lo dice', () => {
    llenarDeCeros('index');
    const falso = 'a'.repeat(40);
    expect(() => volverAtras(git, raiz, falso, avisar)).toThrow(/no está en el clon/);
  });
});
