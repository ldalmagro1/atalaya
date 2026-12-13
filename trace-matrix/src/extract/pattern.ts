import type { Extraction } from './types.js';

/**
 * Busca IDs de issues dentro de un texto a partir de `idPattern` (ATAL-45), que describe una
 * key completa (`^ATAL-\d+$`). Funciones puras: no leen ni escriben nada.
 */
export interface IdMatcher {
  /**
   * Referencias en `text`. Con `underscore`, `atal_27` vale como `ATAL-27` (ramas y nombres de
   * pruebas en Python, donde el guion no está permitido o no se acostumbra).
   */
  scan(text: string, location: string, options?: { underscore?: boolean }): Extraction;
}

/** Un ID no puede estar pegado a otra letra o número. */
const BEFORE = '(?<![A-Za-z0-9])';
const AFTER = '(?![A-Za-z0-9])';

/**
 * Quita las anclas `^` y `$` del patrón, que en un texto más largo nunca coincidirían. Respeta
 * las escapadas (`\$`) y las clases (`[^0-9]`).
 */
export function stripAnchors(pattern: string): string {
  let out = '';
  let inClass = false;
  for (let i = 0; i < pattern.length; i += 1) {
    const char = pattern[i]!;
    if (char === '\\') {
      out += char + (pattern[i + 1] ?? '');
      i += 1;
      continue;
    }
    if (inClass) {
      if (char === ']') inClass = false;
      out += char;
      continue;
    }
    if (char === '[') {
      inClass = true;
      out += char;
      continue;
    }
    if (char === '^' || char === '$') continue;
    out += char;
  }
  return out;
}

/** `_` entre una letra o número y un número pasa a `-`; el largo no cambia. */
const underscoreToHyphen = (text: string) => text.replace(/(?<=[A-Za-z0-9])_(?=\d)/g, '-');

/** Forma de key con separador: letras (y números), `-` o `_`, y un número. */
const WITH_SEPARATOR = /(?<![A-Za-z0-9])([A-Za-z][A-Za-z0-9]*)([-_])(\d{1,9})(?![A-Za-z0-9])/g;
/**
 * Sin separador (`ATAL27`): solo letras, para no partir mal una clave con números. Tampoco puede
 * seguir un separador y un número: `DEM0-7` es una key con separador, no `DEM0`.
 */
const WITHOUT_SEPARATOR = /(?<![A-Za-z0-9])([A-Za-z]+)()(\d{1,9})(?![A-Za-z0-9]|[-_]\d)/g;

/** Distancia de edición entre dos textos cortos (solo se compara con la clave del proyecto). */
function distance(a: string, b: string): number {
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    const current = [i];
    for (let j = 1; j <= b.length; j += 1) {
      current[j] = Math.min(
        previous[j]! + 1,
        current[j - 1]! + 1,
        previous[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    }
    previous = current;
  }
  return previous[b.length]!;
}

/**
 * Arma el buscador. `idPattern` ya está validado como expresión regular por el contrato; aquí
 * se le quitan las anclas, se le agregan bordes y se busca sin distinguir mayúsculas.
 * `projectKey` se usa para las keys parecidas: mismo número con un prefijo a una letra de
 * distancia (`ATL-27`), sin separador (`ATAL27`) o con otro separador del permitido (`ATAL_27`).
 */
export function createIdMatcher(idPattern: string, projectKey: string): IdMatcher {
  const body = stripAnchors(idPattern);
  const search = new RegExp(`${BEFORE}(?:${body})${AFTER}`, 'gi');
  const exact = new RegExp(`^(?:${body})$`, 'i');
  const key = projectKey.toUpperCase();

  return {
    scan(raw, location, options = {}) {
      const text = options.underscore ? underscoreToHyphen(raw) : raw;
      const refs = new Map<string, Extraction['refs'][number]>();
      const taken: [number, number][] = [];
      for (const match of text.matchAll(search)) {
        // Un patrón que admite el texto vacío no es un ID.
        if (match[0].length === 0) continue;
        const issueKey = match[0].toUpperCase();
        refs.set(issueKey, { issueKey, location });
        taken.push([match.index, match.index + match[0].length]);
      }

      const similar = new Map<string, Extraction['similar'][number]>();
      const candidates = [...raw.matchAll(WITH_SEPARATOR)];
      // Con números en la clave (`AB2`), una key sin separador sería ambigua.
      if (/^[A-Z]+$/.test(key)) candidates.push(...raw.matchAll(WITHOUT_SEPARATOR));
      for (const match of candidates) {
        const start = match.index;
        if (taken.some(([from, to]) => start < to && from < start + match[0].length)) continue;
        const [found, prefix = '', separator = '', number = ''] = match;
        const upper = prefix.toUpperCase();
        if (upper.length < 2) continue;
        // Un candidato que el patrón acepta (en otro contexto) no es un error de tipeo.
        if (separator === '-' && exact.test(found)) continue;
        const near = upper === key ? separator !== '-' : distance(upper, key) === 1;
        if (!near) continue;
        const suggestedKey = `${key}-${Number(number)}`;
        if (!exact.test(suggestedKey)) continue;
        similar.set(found, { foundKey: found, suggestedKey, location });
      }
      return { refs: [...refs.values()], similar: [...similar.values()] };
    },
  };
}
