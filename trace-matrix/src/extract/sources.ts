import type { IdMatcher } from './pattern.js';
import type { Extraction } from './types.js';

/** Junta lo encontrado en varias partes de un mismo origen. */
export function merge(parts: Extraction[]): Extraction {
  return {
    refs: parts.flatMap((part) => part.refs),
    similar: parts.flatMap((part) => part.similar),
  };
}

/** Ramas: el nombre, con `_` como separador válido (`atal_27-algo`, `feature/ATAL-27`). */
export function extractFromBranch(matcher: IdMatcher, name: string): Extraction {
  return matcher.scan(name, 'name', { underscore: true });
}

/** Commits: el mensaje completo, no solo la primera línea. */
export function extractFromCommit(matcher: IdMatcher, message: string): Extraction {
  return matcher.scan(message, 'message');
}

/** Pull requests: título, cuerpo y rama origen, cada uno con su ubicación. */
export function extractFromPullRequest(
  matcher: IdMatcher,
  pull: { title: string; body: string | null; headRef: string },
): Extraction {
  return merge([
    matcher.scan(pull.title, 'title'),
    matcher.scan(pull.body ?? '', 'body'),
    matcher.scan(pull.headRef, 'head_ref', { underscore: true }),
  ]);
}
