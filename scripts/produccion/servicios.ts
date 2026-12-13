export interface Servicio {
  nombre: string;
  /** Archivo compilado, relativo a la raíz. */
  entrada: string;
  /** Variables propias de producción; no llevan secretos. */
  env?: Record<string, string>;
}

// Al sumar un servicio nuevo, agregarlo aquí y en `scripts/compilar-servicios.mjs`.
export const SERVICIOS: Servicio[] = [
  { nombre: 'gateway', entrada: 'gateway/dist/index.js', env: { SERVE_WEB: '1' } },
  { nombre: 'pr-reviewer', entrada: 'pr-reviewer/dist/index.js' },
  { nombre: 'sprint-map', entrada: 'sprint-map/dist/index.js' },
  { nombre: 'trace-matrix', entrada: 'trace-matrix/dist/index.js' },
];
