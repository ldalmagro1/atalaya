import { z } from 'zod';

export const Severity = z.enum(['critical', 'major', 'minor', 'nit']);
export type Severity = z.infer<typeof Severity>;

export const Category = z.enum([
  'bug',
  'regression',
  'design',
  'security',
  'conventions',
  'tests',
  'performance',
  'other',
]);
export type Category = z.infer<typeof Category>;

export const Confidence = z.enum(['high', 'medium', 'low']);
export type Confidence = z.infer<typeof Confidence>;

export const Risk = z.enum(['low', 'medium', 'high']);
export type Risk = z.infer<typeof Risk>;

const FindingTitle = z.string().min(3).max(140);
const FindingExplanation = z.string().min(10);

/** El reemplazo exacto de las líneas citadas. Vacío significa borrarlas. */
export const SuggestedChange = z.object({ replacement: z.string().max(20_000) });
export type SuggestedChange = z.infer<typeof SuggestedChange>;

/** Un hallazgo tal como lo entrega Claude: dato de un modelo, siempre se valida. */
export const FindingOutput = z.object({
  severity: Severity,
  category: Category,
  file: z.string().nullable(),
  line_start: z.number().int().positive().nullable(),
  line_end: z.number().int().positive().nullable(),
  title: FindingTitle,
  explanation: FindingExplanation,
  suggestion: z.string().nullable(),
  confidence: Confidence,
  evidence: z.string().nullable(),
  suggested_change: SuggestedChange.nullable().optional(),
});
export type FindingOutput = z.infer<typeof FindingOutput>;

/** El resultado de una revisión. */
export const ReviewOutput = z.object({
  summary: z.string().min(10),
  risk: Risk,
  findings: z.array(FindingOutput).max(30),
});
export type ReviewOutput = z.infer<typeof ReviewOutput>;

/** Una revisión descartada sigue en el historial; solo un borrador se descarta. */
export const ReviewStatus = z.enum(['draft', 'published', 'discarded']);
export type ReviewStatus = z.infer<typeof ReviewStatus>;

export const FindingStatus = z.enum(['pending', 'accepted', 'discarded']);
export type FindingStatus = z.infer<typeof FindingStatus>;

/** Un hallazgo guardado. */
export const Finding = z.object({
  id: z.number().int().positive(),
  /** Posición en el informe: por severidad y luego confianza. */
  idx: z.number().int().nonnegative(),
  severity: Severity,
  category: Category,
  file: z.string().nullable(),
  lineStart: z.number().int().positive().nullable(),
  lineEnd: z.number().int().positive().nullable(),
  title: z.string(),
  explanation: z.string(),
  suggestion: z.string().nullable(),
  confidence: Confidence,
  evidence: z.string().nullable(),
  status: FindingStatus,
  /** «Posible inconveniente»: señala un archivo que no se le entregó a Claude. */
  outsideChanges: z.boolean(),
  /** Solo en los hallazgos con sugerencia aplicable, con las líneas que reemplaza. */
  suggestedChange: SuggestedChange.extend({ original: z.string() }).optional(),
  /** El interruptor «Publicar como sugerencia aplicable». */
  publishSuggestion: z.boolean().optional(),
});
export type Finding = z.infer<typeof Finding>;

/** Una revisión sin sus hallazgos. */
export const ReviewSummary = z.object({
  id: z.number().int().positive(),
  repoOwner: z.string(),
  repoName: z.string(),
  prNumber: z.number().int().positive(),
  prTitle: z.string(),
  prUrl: z.string(),
  headSha: z.string(),
  baseSha: z.string(),
  /** Lo que declara el cliente: informativo, no verificable. */
  reportedModel: z.string().nullable(),
  focusNote: z.string().nullable(),
  /** Archivos que se le entregaron a Claude. */
  files: z.array(z.string()),
  status: ReviewStatus,
  summary: z.string(),
  risk: Risk,
  publishedAt: z.string().nullable(),
  publishedUrl: z.string().nullable(),
  /** En UTC, tal como la guarda SQLite. */
  createdAt: z.string(),
  findingCount: z.number().int().nonnegative(),
  acceptedCount: z.number().int().nonnegative(),
});
export type ReviewSummary = z.infer<typeof ReviewSummary>;

/** Respuesta de `GET /api/tools/pr_reviewer/reviews?repo=owner/nombre`. */
export const ReviewListResponse = z.object({ reviews: z.array(ReviewSummary) });
export type ReviewListResponse = z.infer<typeof ReviewListResponse>;

/** Respuesta de `GET /api/tools/pr_reviewer/reviews/:id`. */
export const ReviewDetail = ReviewSummary.extend({ findings: z.array(Finding) });
export type ReviewDetail = z.infer<typeof ReviewDetail>;

/** Body de `PATCH /reviews/:id/findings/:fid`: solo lo que cambia. */
export const UpdateFindingBody = z
  .strictObject({
    status: FindingStatus.optional(),
    title: FindingTitle.optional(),
    explanation: FindingExplanation.optional(),
    suggestion: z.string().nullable().optional(),
    severity: Severity.optional(),
    publishSuggestion: z.boolean().optional(),
  })
  .refine((body) => Object.values(body).some((value) => value !== undefined), {
    message: 'No hay nada que cambiar.',
  });
export type UpdateFindingBody = z.infer<typeof UpdateFindingBody>;

/** Body de `POST /reviews/:id/findings/bulk`. */
export const BulkFindingsBody = z.strictObject({
  ids: z.array(z.number().int().positive()).min(1).max(100),
  status: FindingStatus,
});
export type BulkFindingsBody = z.infer<typeof BulkFindingsBody>;

/** Un comentario en línea del review, sobre el archivo nuevo (lado `RIGHT`). */
export const PublishInlineComment = z.object({
  path: z.string(),
  line: z.number().int().positive(),
  side: z.literal('RIGHT'),
  /** Solo en un rango de varias líneas. */
  start_line: z.number().int().positive().optional(),
  start_side: z.literal('RIGHT').optional(),
  body: z.string(),
});
export type PublishInlineComment = z.infer<typeof PublishInlineComment>;

const count = z.number().int().nonnegative();

/** Lo que se va a publicar con los hallazgos aceptados. */
export const PublishPlan = z.object({
  /** Markdown del review. */
  body: z.string(),
  inline: z.array(PublishInlineComment),
  /** Los hallazgos que van en el cuerpo, incluidos los posibles inconvenientes. */
  general: z.array(Finding),
  counts: z.object({
    accepted: count,
    inline: count,
    general: count,
    /** De los generales, los posibles inconvenientes. */
    outsideChanges: count,
    /** De los generales, los que señalan líneas que no están en el diff. */
    invalidLines: count,
  }),
});
export type PublishPlan = z.infer<typeof PublishPlan>;

/** Respuesta de `POST /reviews/:id/publish/preview`. */
export const PublishPreviewResponse = PublishPlan.extend({
  /**
   * El antes y el después de cada comentario de `inline`, en su mismo orden; `null` si no lleva
   * sugerencia aplicable. Es solo para la vista previa: no va a GitHub. Falta si ninguno la lleva.
   */
  inlineChanges: z.array(SuggestedChange.extend({ original: z.string() }).nullable()).optional(),
  /** SHA-256 del plan: hay que enviarlo al confirmar. */
  previewHash: z.string(),
});
export type PublishPreviewResponse = z.infer<typeof PublishPreviewResponse>;

/** Body de `POST /reviews/:id/publish`. */
export const PublishBody = z.strictObject({
  previewHash: z.string().regex(/^[0-9a-f]{64}$/, 'debe ser el previewHash de la vista previa'),
});
export type PublishBody = z.infer<typeof PublishBody>;

/** Respuesta de `POST /reviews/:id/publish`. */
export const PublishResponse = z.object({
  htmlUrl: z.string(),
  /** GitHub rechazó los comentarios en línea y todo se publicó en el cuerpo. */
  downgradedToGeneral: z.boolean(),
});
export type PublishResponse = z.infer<typeof PublishResponse>;
