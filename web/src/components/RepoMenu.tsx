import { useEffect, useId, useRef, useState } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { usePlatform } from '../hooks/usePlatform';
import { Button } from './Button';

const linkClass = ({ isActive }: { isActive: boolean }) =>
  `block rounded-xl px-3 py-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 ${
    isActive ? 'bg-background-200 font-bold text-text-900' : 'text-text-800 hover:bg-background-200'
  }`;

const splitPart =
  'inline-flex items-center py-1.5 text-text-900 hover:bg-background-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500';

/** Desplegable de la barra con los repositorios guardados. */
export function RepoMenu() {
  const { repos, selected } = usePlatform();
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const containerRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLDivElement>(null);
  const { pathname } = useLocation();

  useEffect(() => setOpen(false), [pathname]);

  useEffect(() => {
    if (!open) return;
    const isOutside = (target: EventTarget | null) =>
      target instanceof Node && !containerRef.current?.contains(target);
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setOpen(false);
      buttonRef.current?.querySelector('button')?.focus();
    };
    // `focusin` cubre la salida con Tab; `pointerdown`, el click fuera.
    const onLeave = (event: Event) => {
      if (isOutside(event.target)) setOpen(false);
    };
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('pointerdown', onLeave);
    document.addEventListener('focusin', onLeave);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('pointerdown', onLeave);
      document.removeEventListener('focusin', onLeave);
    };
  }, [open]);

  const list = repos.data?.repos ?? [];
  // Con un repo elegido, el botón muestra su nombre.
  const current = list.find((repo) => repo.id === selected.id) ?? selected.repo;

  return (
    <div ref={containerRef} className="relative">
      <div
        ref={buttonRef}
        // Botón dividido (como «Compartir» de Google): el nombre lleva al repo, la flecha abre la lista.
        className={current ? 'inline-flex items-stretch gap-0.5' : ''}
      >
        {current && (
          <Link
            to={`/repos/${current.id}`}
            title={`${current.owner}/${current.name}`}
            className={`${splitPart} rounded-l-full rounded-r-md px-4 font-bold`}
          >
            {current.name}
          </Link>
        )}
        {current ? (
          <button
            type="button"
            aria-expanded={open}
            aria-controls={panelId}
            aria-label="Cambiar de repositorio"
            onClick={() => setOpen((value) => !value)}
            className={`${splitPart} rounded-l-md rounded-r-full pl-3 pr-3.5`}
          >
            <span aria-hidden="true">▾</span>
          </button>
        ) : (
          <Button
            variant="ghost"
            size="medium"
            aria-expanded={open}
            aria-controls={panelId}
            onClick={() => setOpen((value) => !value)}
          >
            Repositorios <span aria-hidden="true">▾</span>
          </Button>
        )}
      </div>
      <nav
        id={panelId}
        aria-label="Repositorios"
        hidden={!open}
        className="absolute left-0 top-full z-40 mt-1 max-h-96 w-72 overflow-y-auto rounded-xl border border-background-300 bg-background-100 p-2 shadow-sm"
      >
        {list.length > 0 && (
          <ul className="divide-y divide-background-200">
            {list.map((repo) => (
              <li key={repo.id} className="py-1">
                <NavLink
                  to={`/repos/${repo.id}`}
                  className={linkClass}
                  onClick={() => setOpen(false)}
                >
                  <span className="break-all">
                    {repo.owner}/{repo.name}
                  </span>
                </NavLink>
              </li>
            ))}
          </ul>
        )}
        {list.length === 0 && (
          <p className="px-3 py-2 text-text-600">
            {repos.data
              ? 'No se guardó ningún repositorio.'
              : repos.error
                ? 'No se pudo cargar la lista.'
                : 'Cargando…'}
          </p>
        )}
      </nav>
    </div>
  );
}
