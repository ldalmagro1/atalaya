import { z } from 'zod';

/** Repositorio público de Atalaya: contra su `main` se compara la versión instalada. */
export const ATALAYA_REPO = { owner: 'ldalmagro1', name: 'atalaya' } as const;

export const versionStateSchema = z.enum([
  'up-to-date',
  /** Hay cambios en `main` que todavía le toca instalar al actualizador. */
  'pending',
  /** Hay cambios en `main` que ya deberían estar instalados. */
  'overdue',
  /** La instalación del último commit de `main` falló. */
  'failed',
  'updating',
  /** Lo instalado tiene commits que no están en `main`. */
  'diverged',
  'unknown',
]);
export type VersionState = z.infer<typeof versionStateSchema>;

export const pendingCommitSchema = z.object({
  sha: z.string(),
  /** Primera línea del mensaje. */
  title: z.string(),
  date: z.string().nullable(),
});
export type PendingCommit = z.infer<typeof pendingCommitSchema>;

/** Lo que anota el actualizador de una instalación permanente. Las fechas van en ISO 8601. */
export const updaterStatusSchema = z.object({
  lastCheck: z.string().nullable(),
  /** Lleva demasiado sin revisar si hay algo que hacer. */
  stale: z.boolean(),
  lastScheduledRun: z.string().nullable(),
  lastResult: z.object({ at: z.string(), result: z.string() }).nullable(),
  failedCommit: z.string().nullable(),
});
export type UpdaterStatus = z.infer<typeof updaterStatusSchema>;

/** Respuesta de `GET /api/system/version`. */
export const versionStatusSchema = z.object({
  checkedAt: z.string(),
  state: versionStateSchema,
  installed: z.string().nullable(),
  /** `null` en una instalación sin actualizador (desarrollo). */
  updater: updaterStatusSchema.nullable(),
  remote: z.discriminatedUnion('ok', [
    z.object({
      ok: z.literal(true),
      head: z.string(),
      /** Del más nuevo al más antiguo. */
      pending: z.array(pendingCommitSchema),
      totalPending: z.number().int().nonnegative(),
    }),
    z.object({ ok: z.literal(false), message: z.string() }),
  ]),
});
export type VersionStatus = z.infer<typeof versionStatusSchema>;
