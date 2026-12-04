import { useId, type ReactNode } from 'react';
import { Card } from './Card';

/** Tarjeta de una sección de la configuración, con su título como nombre accesible. */
export function SettingsSection({ title, children }: { title: ReactNode; children: ReactNode }) {
  const titleId = useId();
  return (
    <section aria-labelledby={titleId}>
      <Card className="space-y-3">
        <h2 id={titleId} className="text-xl">
          {title}
        </h2>
        {children}
      </Card>
    </section>
  );
}
