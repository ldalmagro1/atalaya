import type { ReactNode } from 'react';

export function ErrorBox({
  title = 'Algo salió mal',
  children,
}: {
  title?: string;
  children?: ReactNode;
}) {
  return (
    <div
      role="alert"
      className="rounded-xl border border-text-900 bg-text-900 p-4 text-background-50"
    >
      <p className="font-bold">{title}</p>
      {children ? <div className="mt-1">{children}</div> : null}
    </div>
  );
}
