import { prReviewer } from './pr-reviewer';
import { sprintMap } from './sprint-map';
import type { WebToolModule } from './types';

/**
 * Módulos web de las herramientas, en el orden en que se muestran. Cada una exporta el suyo desde
 * `./<carpeta>/index.ts` y se suma con una línea. Es el único archivo de fuera de esas carpetas
 * que puede importar de ellas.
 */
export const webTools: WebToolModule[] = [prReviewer, sprintMap];
