import { Link } from 'react-router-dom';

export function NotFoundPage({
  title = 'Página no encontrada',
  description = 'La dirección no corresponde a ninguna página de Atalaya.',
}: {
  title?: string;
  description?: string;
}) {
  return (
    <section className="space-y-3">
      <h1>{title}</h1>
      <p className="text-text-600">{description}</p>
      <p>
        <Link
          to="/"
          className="text-accent-600 hover:text-accent-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500"
        >
          Volver al inicio
        </Link>
      </p>
    </section>
  );
}
