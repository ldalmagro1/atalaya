import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';

/**
 * Lectura de lo que anota el actualizador de una instalación permanente (`operacion/actualizador/`).
 * El gateway solo lee: nunca escribe ahí ni pide actualizaciones.
 */

const Commit = z.string().regex(/^[0-9a-f]{40}$/);

const State = z.object({ instalado: Commit.optional(), fallido: Commit.optional() });
const Schedule = z.object({
  revision: z.number().int().positive().optional(),
  automatica: z.number().int().positive().optional(),
});
const Signal = z.object({ latido: z.number().int().positive() });

/** Igual que `VIGENCIA_ACTUALIZACION_MS` de la actualización. */
const SIGNAL_TTL_MS = 60_000;

function readText(path: string): string | null {
  try {
    return readFileSync(path, 'utf8');
  } catch {
    return null;
  }
}

function readJson<T extends z.ZodType>(path: string, schema: T): z.infer<T> | null {
  const text = readText(path);
  if (text === null) return null;
  try {
    const parsed = schema.safeParse(JSON.parse(text));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/** Commit de `HEAD` leído de `.git`, sin ejecutar Git. */
export function readHead(root: string): string | null {
  const git = join(root, '.git');
  const head = readText(join(git, 'HEAD'))?.trim();
  if (!head) return null;
  if (Commit.safeParse(head).success) return head;
  const ref = /^ref: (refs\/heads\/(?!.*\.\.)[\w./-]+)$/.exec(head)?.[1];
  if (!ref) return null;
  const loose = readText(join(git, ref))?.trim();
  const packed = readText(join(git, 'packed-refs'))
    ?.split('\n')
    .find((line) => line.trim().endsWith(` ${ref}`))
    ?.split(' ')[0];
  const parsed = Commit.safeParse(loose ?? packed);
  return parsed.success ? parsed.data : null;
}

const RESULT_LINE =
  /^(\d{4}-\d\d-\d\dT[\d:.]+Z) Resultado: (sin-cambios|actualizada|omitida|revertida|error)\./;

/** La última línea «Resultado: …» del log de la actualización. */
function readLastResult(path: string): { at: string; result: string } | null {
  const lines = readText(path)?.split('\n') ?? [];
  for (let index = lines.length - 1; index >= 0; index--) {
    const match = RESULT_LINE.exec(lines[index] ?? '');
    if (match) return { at: match[1]!, result: match[2]! };
  }
  return null;
}

export interface Installation {
  installed: string | null;
  updating: boolean;
  /** `null` sin actualizador (desarrollo). Los momentos, en milisegundos. */
  updater: {
    lastCheck: number | null;
    lastScheduledRun: number | null;
    lastResult: { at: string; result: string } | null;
    failedCommit: string | null;
  } | null;
}

export function readInstallation(root: string, now = Date.now()): Installation {
  const folder = join(root, 'operacion', 'actualizador');
  const state = readJson(join(folder, 'estado.json'), State);
  if (!state) return { installed: readHead(root), updating: false, updater: null };
  const schedule = readJson(join(folder, 'agenda.json'), Schedule);
  const signal = readJson(join(folder, 'senal.json'), Signal);
  return {
    installed: state.instalado ?? readHead(root),
    updating: signal !== null && Math.abs(now - signal.latido) < SIGNAL_TTL_MS,
    updater: {
      lastCheck: schedule?.revision ?? null,
      lastScheduledRun: schedule?.automatica ?? null,
      lastResult: readLastResult(join(folder, 'actualizacion.log')),
      failedCommit: state.fallido ?? null,
    },
  };
}
