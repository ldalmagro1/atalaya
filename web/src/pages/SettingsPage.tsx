import { useId, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { buttonClass } from '../components/buttonClass';
import { Card } from '../components/Card';

function Option({
  title,
  description,
  to,
  action,
}: {
  title: string;
  description: string;
  to: string;
  action: string;
}) {
  const id = useId();
  return (
    <Card className="flex flex-wrap items-center justify-between gap-3">
      <div>
        <h3 id={id} className="text-base">
          {title}
        </h3>
        <p className="text-sm text-text-600">{description}</p>
      </div>
      <Link
        to={to}
        aria-describedby={id}
        className={buttonClass('secondary', 'font-bold', 'medium')}
      >
        {action}
      </Link>
    </Card>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-2">
      <h2 className="text-xl">{title}</h2>
      {children}
    </section>
  );
}

export function SettingsPage() {
  return (
    <>
      <h1>Configuración</h1>
      <Section title="Conexiones">
        <Option
          title="Claude Code"
          description="Cómo conectarlo con Atalaya y qué herramientas expone."
          to="/claude"
          action="Conectar con Claude"
        />
      </Section>
      <Section title="Status Checks">
        <Option
          title="Estado de la plataforma"
          description="Gateway, herramientas y configuración."
          to="/configuracion/estado"
          action="Revisar estado"
        />
        <Option
          title="Versión instalada"
          description="Si la instalación está al día con main."
          to="/configuracion/version"
          action="Revisar estado"
        />
      </Section>
    </>
  );
}
