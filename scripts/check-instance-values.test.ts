import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buscarValoresPropios } from './check-instance-values.ts';

let raiz: string;

beforeEach(() => {
  raiz = mkdtempSync(join(tmpdir(), 'atalaya-instancia-'));
});
afterEach(() => rmSync(raiz, { recursive: true, force: true }));

const escribir = (ruta: string, contenido: string) => {
  const archivo = join(raiz, ruta);
  mkdirSync(dirname(archivo), { recursive: true });
  writeFileSync(archivo, contenido);
};

const patrones = (ruta?: string) =>
  buscarValoresPropios(raiz)
    .filter((hallazgo) => ruta === undefined || hallazgo.archivo === ruta)
    .map((hallazgo) => hallazgo.patron);

describe('check-instance-values', () => {
  it('falla si el dominio propio aparece en un archivo de código', () => {
    escribir('gateway/src/app.ts', "export const HOST = 'atalaya.lucasdalmagro.com';\n");
    expect(patrones('gateway/src/app.ts')).toEqual(['dominio propio']);
  });

  it('falla si el dominio propio está en la web compilada', () => {
    escribir('web/dist/assets/index-abc.js', 'fetch("https://atalaya.lucasdalmagro.com/api")');
    expect(patrones('web/dist/assets/index-abc.js')).toEqual(['dominio propio']);
  });

  it('no revisa el código compilado de otras carpetas', () => {
    escribir('gateway/dist/app.js', 'atalaya.lucasdalmagro.com');
    expect(patrones()).toEqual([]);
  });

  it('detecta la cuenta de GitHub propia, una ruta de usuario, un sitio de Jira y un correo reales', () => {
    escribir('scripts/a.ts', "const repo = 'ldalmagro1/atalaya';\n");
    escribir('scripts/b.ts', "const ruta = 'C:\\\\Users\\\\Maria\\\\proyectos';\n");
    escribir('scripts/c.ts', "const url = 'https://acme-pagos.atlassian.net/browse/X-1';\n");
    escribir('scripts/d.ts', "const correo = 'alguien@empresa-real.com';\n");
    expect(patrones('scripts/a.ts')).toEqual(['cuenta de GitHub propia']);
    expect(patrones('scripts/b.ts')).toEqual(['ruta de usuario de Windows']);
    expect(patrones('scripts/c.ts')).toEqual(['sitio de Jira real']);
    expect(patrones('scripts/d.ts')).toEqual(['correo real']);
  });

  it('acepta los valores ficticios y las menciones genéricas', () => {
    escribir(
      'gateway/src/ok.ts',
      [
        "const a = 'https://ejemplo.atlassian.net';",
        "const b = 'https://sitio.atlassian.net y https://<sitio>.atlassian.net';",
        "const c = 'persona@ejemplo.test';",
        'const d = "fuera de `C:\\Users`, en C:\\atalaya-prod";',
        "const e = 'C:\\\\Users\\\\usuario\\\\x';",
        "const f = 'atalaya.ejemplo.test';",
      ].join('\n'),
    );
    expect(patrones()).toEqual([]);
  });

  it('respeta las excepciones de los documentos históricos y los fixtures', () => {
    for (const ruta of [
      'DECISIONES.md',
      'docs/documentacion-proyecto/documentos-dinamicos/adr/ADR-004.md',
      'packages/core/test/fixtures/jira/search.json',
      'package-lock.json',
    ]) {
      escribir(ruta, 'https://atalaya.lucasdalmagro.com y persona@empresa-real.com');
    }
    expect(patrones()).toEqual([]);
  });

  it('revisa la guía de instalación y los README', () => {
    escribir('README.md', 'claude mcp add atalaya https://atalaya.lucasdalmagro.com/mcp');
    escribir(
      'docs/documentacion-proyecto/documentos-dinamicos/guia-instalacion.md',
      'curl https://atalaya.lucasdalmagro.com',
    );
    expect(patrones('README.md')).toEqual(['dominio propio']);
    expect(
      patrones('docs/documentacion-proyecto/documentos-dinamicos/guia-instalacion.md'),
    ).toEqual(['dominio propio']);
  });

  it('no mira el .env local, pero sí .env.example', () => {
    escribir('.env', 'PUBLIC_HOSTNAME=atalaya.lucasdalmagro.com');
    expect(patrones()).toEqual([]);
    escribir('.env.example', 'PUBLIC_HOSTNAME=atalaya.lucasdalmagro.com');
    expect(patrones('.env.example')).toEqual(['dominio propio']);
  });

  it('nunca devuelve el valor completo', () => {
    escribir('scripts/x.ts', "const correo = 'alguien@empresa-real.com';\n");
    const [hallazgo] = buscarValoresPropios(raiz);
    expect(hallazgo?.muestra).not.toContain('empresa-real');
  });

  it('con webDist: false no mira la web compilada', () => {
    escribir('web/dist/assets/index-abc.js', 'atalaya.lucasdalmagro.com');
    expect(buscarValoresPropios(raiz, { webDist: false })).toEqual([]);
    expect(buscarValoresPropios(raiz)).toHaveLength(1);
  });

  it('el repositorio está limpio (la web compilada la revisa `npm run check:instance` en CI)', () => {
    const repo = resolve(import.meta.dirname, '..');
    expect(buscarValoresPropios(repo, { webDist: false })).toEqual([]);
  });
});
