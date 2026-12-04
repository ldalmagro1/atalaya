import { useId, useState, type ReactNode } from 'react';

/** Una sección desplegable, cerrada al empezar. Sus acciones se ven también cerrada. */
export function Section({
  title,
  aside,
  actions,
  children,
}: {
  title: string;
  /** Un dato que se lee sin desplegar. */
  aside?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const contentId = useId();
  return (
    <section className="rounded-xl border border-background-200 bg-background-100 shadow-sm">
      <div className="flex flex-wrap items-center gap-3 p-3">
        <h3 className="min-w-0 flex-1 text-xl">
          <button
            type="button"
            aria-expanded={open}
            aria-controls={contentId}
            onClick={() => setOpen((value) => !value)}
            className="flex w-full items-center gap-2 rounded-xl text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500"
          >
            <span aria-hidden="true" className="w-4 shrink-0">
              {open ? '▾' : '▸'}
            </span>
            {title}
          </button>
        </h3>
        {aside}
        {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
      </div>
      {/* Oculto y no desmontado: no se pierde lo que se esté editando. */}
      <div id={contentId} hidden={!open} className="space-y-3 border-t border-background-200 p-3">
        {children}
      </div>
    </section>
  );
}
