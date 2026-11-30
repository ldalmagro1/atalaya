/** Tabla de cobertura por workspace, en el resumen del run (CI) o en la consola. */
import { appendFileSync, existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

/** Carpetas de los workspaces declarados en el `package.json` de la raíz. */
export function workspaces(raiz: string): string[] {
  const { workspaces: declarados } = JSON.parse(
    readFileSync(join(raiz, 'package.json'), 'utf8'),
  ) as { workspaces: string[] };
  return declarados.flatMap((entrada) => {
    if (!entrada.endsWith('/*')) return [entrada];
    const carpeta = entrada.slice(0, -2);
    return readdirSync(join(raiz, carpeta)).map((nombre) => `${carpeta}/${nombre}`);
  });
}

interface Medida {
  pct: number;
  covered: number;
  total: number;
}

const celda = ({ pct, covered, total }: Medida) => `${pct} % (${covered}/${total})`;

export function tabla(raiz: string): string {
  const filas = workspaces(raiz).map((workspace) => {
    const archivo = join(raiz, workspace, 'coverage', 'coverage-summary.json');
    if (!existsSync(archivo)) return `| ${workspace} | sin datos | sin datos |`;
    const { total } = JSON.parse(readFileSync(archivo, 'utf8')) as {
      total: { lines: Medida; branches: Medida };
    };
    return `| ${workspace} | ${celda(total.lines)} | ${celda(total.branches)} |`;
  });
  const encabezado = ['## Cobertura', '', '| Workspace | Líneas | Ramas |', '| --- | --- | --- |'];
  return [...encabezado, ...filas, ''].join('\n');
}

if (import.meta.main) {
  const texto = tabla(resolve(import.meta.dirname, '..', '..'));
  const resumen = process.env.GITHUB_STEP_SUMMARY;
  if (resumen) appendFileSync(resumen, texto);
  else console.log(texto);
}
