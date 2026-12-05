import { AppError, type PullFile } from '@atalaya/core';
import { isIgnored, isLeftOutForNoDiff, isMarkdown } from '../diff/filters.js';

export interface SelectedFiles {
  /** Los que se entregan para revisar, en el orden del PR. */
  included: PullFile[];
  /** Cuántos archivos Markdown del PR quedaron afuera. */
  excludedMarkdown: number;
  /** Los que quedaron afuera solo porque GitHub no envió su diff. */
  withoutDiff: string[];
}

/** Elige qué se revisa: los pedidos o, sin pedido, todos los no ignorados. */
export function selectFiles(files: PullFile[], requested?: string[]): SelectedFiles {
  const wanted = requested && requested.length > 0 ? new Set(requested) : null;
  if (wanted) {
    const present = new Set(files.map((file) => file.filename));
    const unknown = [...wanted].filter((name) => !present.has(name));
    if (unknown.length > 0) {
      throw new AppError(
        'VALIDATION_ERROR',
        `files: no están en el PR: ${unknown.slice(0, 20).join(', ')}`,
        400,
      );
    }
  }
  const included = files.filter((file) => (wanted ? wanted.has(file.filename) : !isIgnored(file)));
  if (included.length === 0) {
    throw new AppError(
      'NOTHING_TO_REVIEW',
      'No hay archivos para revisar: sin «files» no se entregan el Markdown, los archivos sin diff ni los demás ignorados. Para revisarlos hay que pedirlos en «files».',
      422,
    );
  }
  const left = files.filter((file) => !included.includes(file));
  return {
    included,
    excludedMarkdown: left.filter(isMarkdown).length,
    withoutDiff: left.filter(isLeftOutForNoDiff).map((file) => file.filename),
  };
}
