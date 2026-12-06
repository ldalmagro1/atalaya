import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { PROJECT_NAME } from '@atalaya/contracts';
import logo from '../assets/atalaya-icono.svg';
import { PlatformProvider, usePlatform } from '../hooks/usePlatform';
import { useTheme } from '../theme/ThemeProvider';
import { AccessAlerts } from './AccessAlerts';
import { Button } from './Button';
import { buttonClass } from './buttonClass';
import { LogoutLink } from './LogoutLink';
import { RepoMenu } from './RepoMenu';
import { SessionNotice } from './SessionNotice';
import { ToolNav } from './ToolNav';

function HeaderLogout() {
  const { instance } = usePlatform();
  return <LogoutLink publicHostname={instance.data?.publicHostname ?? null} />;
}

export function Layout() {
  const { theme, toggleTheme } = useTheme();
  const next = theme === 'dark' ? 'claro' : 'oscuro';
  // El inicio ya lista los repositorios: ahí el desplegable sobra.
  const { pathname } = useLocation();
  const isHome = pathname === '/';

  return (
    <PlatformProvider>
      <div className="min-h-screen">
        <header className="border-b border-background-200 bg-background-100">
          {/* A todo el ancho: la marca y los botones quedan en los bordes de la pantalla. */}
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 px-3 py-2">
            <Link
              to="/"
              className="mr-2 flex items-center gap-2 font-heading text-xl font-bold text-text-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500"
            >
              {/* Decorativo: el nombre del enlace ya lo da el texto. */}
              <img src={logo} alt="" width={32} height={32} className="h-8 w-8" />
              {PROJECT_NAME}
            </Link>
            {!isHome && <RepoMenu />}
            <ToolNav />
            <div className="ml-auto flex items-center gap-1">
              <NavLink
                to="/configuracion"
                aria-label="Configuración"
                title="Configuración"
                className={({ isActive }) =>
                  buttonClass('ghost', isActive ? 'bg-background-200' : '')
                }
              >
                <span aria-hidden="true">⚙</span>
              </NavLink>
              <Button
                variant="ghost"
                aria-label={`Cambiar a tema ${next}`}
                title={`Cambiar a tema ${next}`}
                onClick={toggleTheme}
              >
                <span aria-hidden="true">{theme === 'dark' ? '☀' : '☾'}</span>
              </Button>
              <HeaderLogout />
            </div>
          </div>
        </header>
        <main className="mx-auto max-w-5xl space-y-6 px-4 pb-12 pt-6">
          <SessionNotice />
          <AccessAlerts pathname={pathname} />
          <Outlet />
        </main>
      </div>
    </PlatformProvider>
  );
}
