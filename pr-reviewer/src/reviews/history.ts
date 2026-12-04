/** Máximo de PRs anteriores que se incluyen en el historial. */
export const MAX_HISTORY_PULLS = 10;

export interface PastReview {
  prNumber: number;
  /** `YYYY-MM-DD HH:MM:SS`, en UTC. */
  createdAt: string;
  /** Archivos entregados en esa revisión. */
  files: string[];
  accepted: { title: string; file: string | null }[];
}

export interface HistoryEntry {
  prNumber: number;
  /** Fecha de su revisión más reciente, `YYYY-MM-DD`. */
  date: string;
  titles: string[];
}

export interface CurrentPull {
  /** Archivos de código del PR actual (sin los ignorados, salvo que se hayan pedido). */
  files: ReadonlySet<string>;
  title: string;
  body: string | null;
}

/** Números `#N` citados en el título o la descripción; no cuenta `otro/repo#N`. */
export function mentionedPulls(text: string): Set<number> {
  return new Set([...text.matchAll(/(?<![\w/#])#(\d+)\b/g)].map((match) => Number(match[1])));
}

/**
 * Los PRs anteriores vinculados con el actual: comparten un archivo, tienen un hallazgo aceptado
 * sobre uno de sus archivos o aparecen citados en su título o descripción. `reviews` llega de la
 * más reciente a la más antigua y solo con hallazgos aceptados.
 */
export function relatedHistory(reviews: PastReview[], current: CurrentPull): HistoryEntry[] {
  const mentioned = mentionedPulls(`${current.title}\n${current.body ?? ''}`);
  const isRelated = (review: PastReview) =>
    mentioned.has(review.prNumber) ||
    review.files.some((file) => current.files.has(file)) ||
    review.accepted.some(({ file }) => file !== null && current.files.has(file));

  const related = new Set(reviews.filter(isRelated).map((review) => review.prNumber));
  const entries = new Map<number, HistoryEntry>();
  // De un PR vinculado se juntan los hallazgos aceptados de todas sus revisiones.
  for (const review of reviews) {
    if (!related.has(review.prNumber)) continue;
    const entry = entries.get(review.prNumber) ?? {
      prNumber: review.prNumber,
      date: review.createdAt.slice(0, 10),
      titles: [],
    };
    for (const { title } of review.accepted) {
      if (!entry.titles.includes(title)) entry.titles.push(title);
    }
    entries.set(review.prNumber, entry);
  }
  return [...entries.values()].slice(0, MAX_HISTORY_PULLS);
}
