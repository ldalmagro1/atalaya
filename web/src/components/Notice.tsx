import type { ReactNode } from 'react';

export type NoticeVariant = 'success' | 'warning' | 'error' | 'info';

const variants: Record<NoticeVariant, string> = {
  success: 'border-accent-300 bg-accent-100 text-accent-900',
  warning: 'border-text-900 bg-background-200 text-text-900',
  error: 'border-text-900 bg-text-900 text-background-50',
  info: 'border-secondary-300 bg-secondary-100 text-secondary-900',
};

/** Aviso de ancho completo. Las advertencias y los errores se anuncian como alerta. */
export function Notice({
  variant,
  action,
  children,
}: {
  variant: NoticeVariant;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div
      role={variant === 'warning' || variant === 'error' ? 'alert' : 'status'}
      className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3 ${variants[variant]}`}
    >
      <p>{children}</p>
      {action}
    </div>
  );
}
