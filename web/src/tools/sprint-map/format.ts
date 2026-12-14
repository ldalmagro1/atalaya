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

const clock = new Intl.DateTimeFormat('es', { hour: '2-digit', minute: '2-digit' });

/** «Hoy, 10:15» o «4 dic 2026, 10:15». */
export function formatSavedAt(iso: string, now: number): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const today = date.toDateString() === new Date(now).toDateString();
  return `${today ? 'Hoy' : formatDate(iso)}, ${clock.format(date)}`;
}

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

/** Los avisos que el servicio entrega como código. */
const WARNINGS: Record<string, string> = {
  ASSIGNEES_UNAVAILABLE:
    'La conexión con Jira no permite listar a quién asignar: vuelve a conectar la cuenta.',
  BLOCKER_STATUS_UNKNOWN:
    'No se conoce el estado de algún bloqueo de otro proyecto: se cuenta como pendiente.',
  ISSUES_NOT_READABLE: 'Jira no dejó leer algunas historias: figuran solo con su clave.',
  JIRA_MAX_PAGES_REACHED: 'El proyecto es muy grande: Jira entregó solo una parte.',
  STORY_POINTS_FIELD_NOT_CONFIGURED:
    'No está elegido el campo de puntos de Jira: nada figura estimado.',
};

export const warningText = (code: string) => WARNINGS[code] ?? code;
