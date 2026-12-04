import { AppError, type PullFile } from '@atalaya/core';
import { isIgnored, isMarkdown } from '../diff/filters.js';

export interface SelectedFiles {
  /** Los que se entregan para revisar, en el orden del PR. */
  included: PullFile[];
  /** Cuántos archivos Markdown quedaron afuera. */
  excludedMarkdown: number;
}

/**
 * Elige qué se revisa: los pedidos o, sin pedido, todos los no ignorados. El Markdown no se
 * entrega nunca.
 */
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
  const candidates = wanted ? files.filter((file) => wanted.has(file.filename)) : files;
  const included = candidates.filter((file) => (wanted ? !isMarkdown(file) : !isIgnored(file)));
  if (included.length === 0) {
    throw new AppError(
      'NOTHING_TO_REVIEW',
      'No hay archivos para revisar: el Markdown no se entrega y los demás están ignorados o no se pidieron.',
      422,
    );
  }
  return { included, excludedMarkdown: candidates.filter(isMarkdown).length };
}
