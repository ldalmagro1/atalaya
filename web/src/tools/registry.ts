import { prReviewer } from './pr-reviewer';
import { sprintMap } from './sprint-map';
import { traceMatrix } from './trace-matrix';
import type { WebToolModule } from './types';

/**
 * Herramientas que el gateway registra pero la web de producción no muestra: ni en la barra, ni
 * en la configuración, ni su pantalla. En desarrollo (`npm run dev`) se ven todas. La matriz de
 * trazabilidad está oculta mientras se decide si se publica (ver `DECISIONES.md`); para mostrarla
 * en producción, se vacía esta lista.
 */
const HIDDEN_IN_PRODUCTION: readonly string[] = ['trace_matrix'];

/** `true` si la web no debe mostrar esa herramienta en esta compilación. */
export function isHidden(toolId: string): boolean {
  return !import.meta.env.DEV && HIDDEN_IN_PRODUCTION.includes(toolId);
}

/**
 * Módulos web de las herramientas, en el orden en que se muestran. Cada una exporta el suyo desde
 * `./<carpeta>/index.ts` y se suma con una línea. Es el único archivo de fuera de esas carpetas
 * que puede importar de ellas.
 */
export const webTools: WebToolModule[] = [
  prReviewer,
  sprintMap,
  ...(isHidden('trace_matrix') ? [] : [traceMatrix]),
];
