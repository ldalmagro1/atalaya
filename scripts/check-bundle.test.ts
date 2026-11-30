import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { revisarBundle } from './check-bundle.ts';

let carpeta: string;
beforeEach(() => {
  carpeta = mkdtempSync(join(tmpdir(), 'atalaya-bundle-'));
  mkdirSync(join(carpeta, 'assets'));
});
afterEach(() => rmSync(carpeta, { recursive: true, force: true }));

const escribir = (texto: string, archivo = 'assets/index.js') =>
  writeFileSync(join(carpeta, archivo), texto);

// Los valores se arman en partes para que el control de secretos no los tome por reales.
const unir = (...partes: string[]) => partes.join('');
const VALOR = 'valor-falso';

describe('revisarBundle', () => {
  it.each([
    ['un marcador', unir('atalaya-ci-', 'marker-', VALOR)],
    ['ghp_', unir('gh', 'p_', VALOR)],
    ['github_pat_', unir('github', '_pat_', VALOR)],
    ['gho_', unir('gh', 'o_', VALOR)],
    ['sk-ant-', unir('sk-', 'ant-', VALOR)],
    ['un token de Slack', unir('xo', 'xb-', VALOR)],
    ['un token de Atlassian', unir('ATA', 'TT', VALOR)],
    ['env.X', 'const t=process.env.GITHUB_TOKEN;'],
    ['env?.X', 'import.meta.env?.INTERNAL_TOKEN'],
    ["env['X']", "env['JIRA_EMAIL']"],
    ['X="valor"', unir('const JIRA_API_', `TOKEN="${VALOR}"`)],
    ['X: "valor"', unir('{GITHUB_', `TOKEN:\`${VALOR}\`}`)],
    ['"X": "valor"', unir('{"INTERNAL_', `TOKEN":"${VALOR}"}`)],
    ['X=valor', unir('GITHUB_', `TOKEN=${VALOR}`)],
  ])('falla con %s, sin mostrar el valor', (_, texto) => {
    escribir(texto);
    const hallazgos = revisarBundle(carpeta);
    expect(hallazgos.length).toBeGreaterThan(0);
    expect(hallazgos[0]!.archivo).toBe('assets/index.js');
    expect(JSON.stringify(hallazgos)).not.toContain(VALOR);
  });

  it('permite nombrar una variable en un texto de ayuda', () => {
    escribir(
      'a="Revisa GITHUB_TOKEN en el `.env`.";b={children:`GITHUB_TOKEN`};c="Falta JIRA_EMAIL: complétala"',
    );
    expect(revisarBundle(carpeta)).toEqual([]);
  });

  it('no lee fuentes ni imágenes', () => {
    escribir(unir('gh', 'p_', VALOR), 'assets/fuente.woff2');
    expect(revisarBundle(carpeta)).toEqual([]);
  });
});
