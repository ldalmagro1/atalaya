import { Suspense, lazy } from 'react';
import { Route, Routes, useRoutes, type RouteObject } from 'react-router-dom';
import { Layout } from './components/Layout';
import { Spinner } from './components/Spinner';
import { AddRepoPage } from './pages/AddRepoPage';
import { BacklogChangeLink, BacklogChangesPage } from './pages/BacklogChangesPage';
import { ClaudePage } from './pages/ClaudePage';
import { HomePage } from './pages/HomePage';
import { NotFoundPage } from './pages/NotFoundPage';
import { PlatformStatusPage } from './pages/PlatformStatusPage';
import { RepoPage } from './pages/RepoPage';
import { RepoSettingsPage } from './pages/RepoSettingsPage';
import { SettingsPage } from './pages/SettingsPage';
import { VersionStatusPage } from './pages/VersionStatusPage';
import { webTools } from './tools/registry';

// En el build de producción `DEV` es `false` y el import se elimina junto con la página.
const ComponentsPage = import.meta.env.DEV
  ? lazy(() =>
      import('./pages/ComponentsPage').then((module) => ({ default: module.ComponentsPage })),
    )
  : null;

/** Rutas de una herramienta, relativas a `/tools/:toolId/`, con su propio «no encontrado». */
function ToolRoutes({ routes }: { routes: RouteObject[] }) {
  return useRoutes([...routes, { path: '*', element: <NotFoundPage /> }]);
}

export function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<HomePage />} />
        <Route path="repos/nuevo" element={<AddRepoPage />} />
        <Route path="repos/:id" element={<RepoPage />} />
        <Route path="repos/:id/settings" element={<RepoSettingsPage />} />
        <Route path="configuracion" element={<SettingsPage />} />
        <Route path="configuracion/estado" element={<PlatformStatusPage />} />
        <Route path="configuracion/version" element={<VersionStatusPage />} />
        <Route path="claude" element={<ClaudePage />} />
        <Route path="repos/:id/backlog-changes" element={<BacklogChangesPage />} />
        <Route path="backlog-changes" element={<BacklogChangeLink />} />
        {webTools.map(({ toolId, routes }) =>
          routes ? (
            <Route
              key={toolId}
              path={`tools/${toolId}/*`}
              element={<ToolRoutes routes={routes} />}
            />
          ) : null,
        )}
        {ComponentsPage && (
          <Route
            path="dev/componentes"
            element={
              <Suspense fallback={<Spinner />}>
                <ComponentsPage />
              </Suspense>
            }
          />
        )}
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}
