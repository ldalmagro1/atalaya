import { z } from 'zod';

/** Estado de un archivo dentro de un PR, como lo informa GitHub. */
export const PullFileStatus = z.enum([
  'added',
  'modified',
  'removed',
  'renamed',
  'copied',
  'changed',
  'unchanged',
]);
export type PullFileStatus = z.infer<typeof PullFileStatus>;

/** Un PR abierto en la lista. Título y autor son de un tercero: dato no confiable. */
export const PullSummary = z.object({
  number: z.number().int().positive(),
  title: z.string(),
  author: z.string(),
  updatedAt: z.string(),
  htmlUrl: z.string(),
});
export type PullSummary = z.infer<typeof PullSummary>;

/** Un archivo del PR, sin su diff. */
export const PullFileEntry = z.object({
  filename: z.string(),
  status: PullFileStatus,
  additions: z.number().int().nonnegative(),
  deletions: z.number().int().nonnegative(),
  /** Largo del diff en caracteres; 0 si GitHub no lo envía. */
  patchChars: z.number().int().nonnegative(),
  /** Desmarcado por defecto al elegir qué revisar. */
  ignored: z.boolean(),
  /** `false` si no se entrega aunque se marque (el Markdown). */
  deliverable: z.boolean(),
});
export type PullFileEntry = z.infer<typeof PullFileEntry>;

/** Respuesta de `GET /api/tools/pr_reviewer/repos/:owner/:name/pulls`. */
export const PullListResponse = z.object({ pulls: z.array(PullSummary) });
export type PullListResponse = z.infer<typeof PullListResponse>;

/** Respuesta de `GET /api/tools/pr_reviewer/repos/:owner/:name/pulls/:number`. */
export const PullDetailResponse = PullSummary.extend({
  body: z.string().nullable(),
  headSha: z.string(),
  baseSha: z.string(),
  headRef: z.string(),
  baseRef: z.string(),
  files: z.array(PullFileEntry),
});
export type PullDetailResponse = z.infer<typeof PullDetailResponse>;

/** Body de `POST /api/tools/pr_reviewer/repos/:owner/:name/pulls/:number/input-size`. */
export const PullInputSizeBody = z.strictObject({
  /** Archivos a medir; sin esto, los no ignorados. Los que no se entregan se omiten. */
  files: z.array(z.string().min(1)).max(300).optional(),
});
export type PullInputSizeBody = z.infer<typeof PullInputSizeBody>;

const chars = z.number().int().nonnegative();

/**
 * Cuánto mide el texto que recibiría Claude: `baseChars` más los `chars` de cada archivo elegido
 * (sin el foco pedido), contra `maxChars`.
 */
export const PullInputSizeResponse = z.object({
  headSha: z.string(),
  maxChars: z.number().int().positive(),
  /** Contexto, datos y descripción del PR e historial. */
  baseChars: chars,
  files: z.array(z.object({ filename: z.string(), chars })),
});
export type PullInputSizeResponse = z.infer<typeof PullInputSizeResponse>;
