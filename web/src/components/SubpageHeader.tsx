import { Link } from 'react-router-dom';
import { buttonClass } from './buttonClass';

/** Flecha circular: repetir un chequeo. */
function RefreshIcon({ spinning }: { spinning: boolean }) {
  return (
    <svg
      className={`h-5 w-5 ${spinning ? 'animate-spin' : ''}`}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M21 12a9 9 0 1 1-2.64-6.36" />
      <path d="M21 3v6h-6" />
    </svg>
  );
}

/** Encabezado de una pantalla abierta desde Configuración: volver y, si es un chequeo, repetirlo. */
export function SubpageHeader({
  title,
  refresh,
}: {
  title: string;
  refresh?: { run: () => void; running: boolean };
}) {
  return (
    <div className="space-y-3">
      <Link to="/configuracion" className={buttonClass('ghost', '-ml-3', 'medium')}>
        <span aria-hidden="true">←</span> Configuración
      </Link>
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-2xl">{title}</h1>
        {refresh && (
          <button
            type="button"
            aria-label="Repetir el chequeo"
            title="Repetir el chequeo"
            disabled={refresh.running}
            onClick={refresh.run}
            className={buttonClass('secondary', '', 'small')}
          >
            <RefreshIcon spinning={refresh.running} />
          </button>
        )}
      </div>
    </div>
  );
}
