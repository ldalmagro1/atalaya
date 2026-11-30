import type { ReactNode } from 'react';

export type BadgeVariant = 'critical' | 'major' | 'minor' | 'nit' | 'success' | 'error' | 'neutral';

const variants: Record<BadgeVariant, string> = {
  critical: 'bg-text-900 text-background-50',
  major: 'bg-background-200 text-text-900 ring-1 ring-inset ring-text-900',
  minor: 'bg-secondary-100 text-secondary-900',
  nit: 'bg-background-100 text-text-800 ring-1 ring-inset ring-background-300',
  success: 'bg-accent-100 text-accent-900',
  error: 'bg-text-900 text-background-50',
  neutral: 'bg-background-200 text-text-800',
};

export function Badge({
  variant = 'neutral',
  children,
}: {
  variant?: BadgeVariant;
  children: ReactNode;
}) {
  return (
    <span
      className={`inline-flex items-center rounded-xl px-2 py-0.5 text-sm font-bold ${variants[variant]}`}
    >
      {children}
    </span>
  );
}
