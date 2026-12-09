const MINUTE = 60_000;

/** `true` si la lectura tiene más de `afterMinutes` minutos (o su fecha no se entiende). */
export function isOlderThan(readAt: string, afterMinutes: number, now: number): boolean {
  const read = Date.parse(readAt);
  if (Number.isNaN(read)) return true;
  return now - read > afterMinutes * MINUTE;
}

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

/** «hace 3 minutos», «hace 2 horas»… */
export function timeAgo(readAt: string, now: number): string {
  const read = Date.parse(readAt);
  if (Number.isNaN(read)) return 'hace un tiempo';
  const minutes = Math.max(0, Math.floor((now - read) / MINUTE));
  if (minutes < 1) return 'hace menos de un minuto';
  if (minutes < 60) return `hace ${plural(minutes, 'minuto', 'minutos')}`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `hace ${plural(hours, 'hora', 'horas')}`;
  return `hace ${plural(Math.floor(hours / 24), 'día', 'días')}`;
}

const dayMonth = new Intl.DateTimeFormat('es', { day: 'numeric', month: 'long' });
const dayShortMonth = new Intl.DateTimeFormat('es', { day: 'numeric', month: 'short' });
const fullDate = new Intl.DateTimeFormat('es', { day: 'numeric', month: 'short', year: 'numeric' });

export const formatDate = (iso: string): string => {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : fullDate.format(date).replace(/\./g, '');
};

/** «1 al 14 de diciembre» o «28 nov al 11 dic», según el mes. */
export function formatRange(start: string | null, end: string | null): string | null {
  const from = start === null ? null : new Date(start);
  const to = end === null ? null : new Date(end);
  if (from && Number.isNaN(from.getTime())) return null;
  if (to && Number.isNaN(to.getTime())) return null;
  if (from && to) {
    if (from.getMonth() === to.getMonth() && from.getFullYear() === to.getFullYear()) {
      return `${from.getDate()} al ${dayMonth.format(to)}`;
    }
    return `${dayShortMonth.format(from).replace(/\./g, '')} al ${dayShortMonth.format(to).replace(/\./g, '')}`;
  }
  if (to) return `hasta el ${dayMonth.format(to)}`;
  if (from) return `desde el ${dayMonth.format(from)}`;
  return null;
}

export const businessDays = (count: number): string =>
  `${count} ${count === 1 ? 'día hábil restante' : 'días hábiles restantes'}`;
