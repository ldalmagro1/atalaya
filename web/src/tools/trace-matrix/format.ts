const date = new Intl.DateTimeFormat('es', { day: 'numeric', month: 'short', year: 'numeric' });
const clock = new Intl.DateTimeFormat('es', { hour: '2-digit', minute: '2-digit' });

/** «Hoy, 10:42» o «4 dic 2026, 10:42». */
export function formatScanTime(iso: string, now: number = Date.now()): string {
  const value = new Date(iso);
  if (Number.isNaN(value.getTime())) return iso;
  const today = value.toDateString() === new Date(now).toDateString();
  return `${today ? 'hoy' : date.format(value).replace(/\./g, '')}, ${clock.format(value)}`;
}

/** «+4 puntos desde el escaneo anterior»; `null` si no hay con qué comparar. */
export function coverageDelta(percent: number | null, previous: number | null): string | null {
  if (percent === null || previous === null) return null;
  const delta = Math.round((percent - previous) * 10) / 10;
  if (delta === 0) return 'Sin cambios desde el escaneo anterior';
  const text = String(Math.abs(delta)).replace('.', ',');
  const unit = Math.abs(delta) === 1 ? 'punto' : 'puntos';
  return `${delta > 0 ? '+' : '−'}${text} ${unit} desde el escaneo anterior`;
}

/** Lo que dice cada aviso de un escaneo o de la lectura de Jira incompletos. */
const WARNINGS: Record<string, string> = {
  BRANCHES_TRUNCATED:
    'GitHub no entregó todas las ramas: puede haber filas sin implementación que sí la tienen.',
  COMMITS_TRUNCATED:
    'GitHub no entregó todos los commits: puede haber filas sin implementación que sí la tienen.',
  PULL_REQUESTS_TRUNCATED:
    'GitHub no entregó todos los pull requests: puede haber filas sin implementación que sí la tienen.',
  TREE_TRUNCATED:
    'GitHub no entregó todos los archivos del repositorio: puede haber User Stories sin pruebas que sí las tienen.',
  TEST_FILES_SKIPPED:
    'Algún archivo de prueba no se leyó (pesa más de 1 MB o no es de texto): puede faltar alguna prueba.',
  TEST_FILES_TRUNCATED:
    'Hay más archivos de prueba que el máximo que se lee en un escaneo: puede faltar alguna prueba.',
  PULL_COMMITS_TRUNCATED:
    'Algún pull request tiene más commits de los que se leen: puede haber código sin User Story mal clasificado.',
  JIRA_MAX_PAGES_REACHED:
    'Jira tiene más User Stories de las que se leen de una vez: puede faltar alguna fila.',
};

export const warningText = (code: string) => WARNINGS[code] ?? `Aviso del escaneo: ${code}.`;
