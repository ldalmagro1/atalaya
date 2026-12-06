import type { Category, Confidence, ReviewStatus, Risk, Severity } from '@atalaya/contracts';
import type { BadgeVariant } from '../../components/Badge';

interface Label {
  text: string;
  variant: BadgeVariant;
}

// Sin colores fijos: la gravedad se marca por intensidad (ver «Colores de estado» en DECISIONES.md).
export const SEVERITY: Record<Severity, Label & { heading: string }> = {
  critical: { text: 'Crítico', variant: 'critical', heading: 'Críticos' },
  major: { text: 'Mayor', variant: 'major', heading: 'Mayores' },
  minor: { text: 'Menor', variant: 'minor', heading: 'Menores' },
  nit: { text: 'Nit', variant: 'nit', heading: 'Nits' },
};

export const CONFIDENCE: Record<Confidence, Label> = {
  high: { text: 'Confianza alta', variant: 'success' },
  medium: { text: 'Confianza media', variant: 'major' },
  low: { text: 'Confianza baja', variant: 'neutral' },
};

export const RISK: Record<Risk, Label> = {
  low: { text: 'Riesgo bajo', variant: 'success' },
  medium: { text: 'Riesgo medio', variant: 'major' },
  high: { text: 'Riesgo alto', variant: 'critical' },
};

export const STATUS: Record<ReviewStatus, Label> = {
  draft: { text: 'No publicada', variant: 'minor' },
  published: { text: 'Publicada', variant: 'success' },
  discarded: { text: 'Descartada', variant: 'neutral' },
};

export const CATEGORY: Record<Category, string> = {
  bug: 'Error',
  regression: 'Regresión',
  design: 'Diseño',
  security: 'Seguridad',
  conventions: 'Convenciones',
  tests: 'Tests',
  performance: 'Rendimiento',
  other: 'Otro',
};
