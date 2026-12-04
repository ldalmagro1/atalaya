const dateTime = new Intl.DateTimeFormat('es', { dateStyle: 'medium', timeStyle: 'short' });
const integer = new Intl.NumberFormat('es');

/** Fecha y hora local de una fecha ISO o de SQLite (`YYYY-MM-DD HH:MM:SS`, en UTC). */
export function formatDate(value: string): string {
  const sqlite = /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(value);
  const date = new Date(sqlite ? `${value.replace(' ', 'T')}Z` : value);
  return Number.isNaN(date.getTime()) ? value : dateTime.format(date);
}

export const formatNumber = (value: number): string => integer.format(value);

/** `archivo:líneas` de un hallazgo; `null` si es general. */
export function location(finding: {
  file: string | null;
  lineStart: number | null;
  lineEnd: number | null;
}): string | null {
  const { file, lineStart, lineEnd } = finding;
  if (file === null) return null;
  if (lineStart === null) return file;
  const range = lineEnd !== null && lineEnd !== lineStart ? `${lineStart}-${lineEnd}` : lineStart;
  return `${file}:${range}`;
}

/** Los enlaces que llegan en datos de terceros solo se siguen si son `https`. */
export const safeUrl = (url: string): string | undefined =>
  url.startsWith('https://') ? url : undefined;
