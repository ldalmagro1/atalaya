import { useEffect, useId, useRef, useState } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { usePlatform } from '../hooks/usePlatform';
import { Button } from './Button';

const linkClass = ({ isActive }: { isActive: boolean }) =>
  `block rounded-xl px-3 py-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 ${
    isActive ? 'bg-background-200 font-bold text-text-900' : 'text-text-800 hover:bg-background-200'
  }`;

/** Desplegable de la barra: el inicio y cada repositorio guardado. */
export function RepoMenu() {
  const { repos } = usePlatform();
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

  return (
    <div ref={containerRef} className="relative">
      <div ref={buttonRef}>
        <Button
          variant="ghost"
          aria-expanded={open}
          aria-controls={panelId}
          onClick={() => setOpen((current) => !current)}
        >
          Repositorios <span aria-hidden="true">▾</span>
        </Button>
      </div>
      <nav
        id={panelId}
        aria-label="Repositorios"
        hidden={!open}
        className="absolute left-0 top-full z-40 mt-1 max-h-96 w-72 overflow-y-auto rounded-xl border border-background-300 bg-background-100 p-2 shadow-sm"
      >
        <ul className="space-y-1">
          <li>
            <NavLink to="/" end className={linkClass} onClick={() => setOpen(false)}>
              Inicio / agregar repositorio
            </NavLink>
          </li>
          {list.map((repo) => (
            <li key={repo.id} className="border-t border-background-200 pt-1">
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
        {!repos.data && (
          <p className="px-3 py-2 text-sm text-text-600">
            {repos.error ? 'No se pudo cargar la lista.' : 'Cargando…'}
          </p>
        )}
      </nav>
    </div>
  );
}
