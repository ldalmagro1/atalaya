import type { ReactNode } from 'react';

export type NoticeVariant = 'success' | 'warning' | 'error' | 'info';

const variants: Record<NoticeVariant, string> = {
  success: 'border-accent-300 bg-accent-100 text-accent-900',
  warning: 'border-secondary-300 bg-secondary-100 text-secondary-900',
  // Mismo turquesa que la advertencia: al error lo distingue el borde marcado.
  error: 'border-secondary-700 bg-secondary-100 text-secondary-900',
  info: 'border-secondary-300 bg-secondary-100 text-secondary-900',
};

/** Los botones de un aviso van compactos, sea cual sea su variante. */
const actionSize = 'shrink-0 [&>*]:px-3 [&>*]:py-1 [&>*]:text-base';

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
      className={`flex items-center gap-3 rounded-xl border px-3 py-2 text-base ${variants[variant]}`}
    >
      <p className="min-w-0 flex-1">{children}</p>
      {action && <div className={actionSize}>{action}</div>}
    </div>
  );
}
