import type { ReactNode } from 'react';

export type NoticeVariant = 'success' | 'warning' | 'error' | 'info';

const variants: Record<NoticeVariant, string> = {
  success: 'border-accent-300 bg-accent-100 text-accent-900',
  warning:
    'border-amber-300 bg-amber-100 text-amber-800 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200',
  error:
    'border-red-300 bg-red-100 text-red-800 dark:border-red-800 dark:bg-red-950 dark:text-red-200',
  info: 'border-slate-300 bg-slate-100 text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200',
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
