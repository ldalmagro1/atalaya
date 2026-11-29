import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { RepoCheckResult } from '@atalaya/contracts';
import { api } from '../api/client';
import { describeApiError } from '../api/errorMessages';
import { Badge } from './Badge';
import { Button } from './Button';
import { ErrorBox } from './ErrorBox';
import { GitHubIcon } from './GitHub';
import { Spinner } from './Spinner';

type CheckState =
  | { status: 'idle' }
  | { status: 'checking' }
  | { status: 'done'; result: RepoCheckResult }
  | { status: 'failed'; message: string };

const PERMISSIONS = [
  { key: 'repoFound', label: 'Repositorio encontrado' },
  { key: 'canReadPulls', label: 'Leer pull requests' },
  { key: 'canReadContents', label: 'Leer el contenido' },
] as const;

/** Verifica el acceso del token a un repo y muestra cada permiso. */
export function GitHubAccessCheck({
  repoId,
  onChecked,
  autoRun = false,
  actions,
  floating = false,
}: {
  repoId: number;
  /** Fija los botones abajo a la derecha de la pantalla; el resultado queda en la página. */
  floating?: boolean;
  /** Otros botones que comparten la fila con el de verificar. */
  actions?: ReactNode;
  /** Verifica al mostrarse, sin esperar el click (tras el alta de un repo). */
  autoRun?: boolean;
  /** El gateway guarda la rama por defecto al verificar: permite volver a leer el repo. */
  onChecked?: (result: RepoCheckResult) => void;
}) {
  const [state, setState] = useState<CheckState>({ status: 'idle' });

  const check = async () => {
    setState({ status: 'checking' });
    try {
      const result = await api.checkGitHub(repoId);
      setState({ status: 'done', result });
      onChecked?.(result);
    } catch (error) {
      setState({ status: 'failed', message: describeApiError(error) });
    }
  };

  // El ref evita un segundo pedido cuando React repite el efecto (modo estricto).
  const started = useRef(false);
  useEffect(() => {
    if (!autoRun || started.current) return;
    started.current = true;
    void check();
  }, []);

  return (
    <div className="space-y-3 font-github">
      {state.status === 'failed' && (
        <ErrorBox title="No se pudo verificar el acceso">{state.message}</ErrorBox>
      )}

      {state.status === 'done' && (
        <div role="status" className="space-y-2">
          <p>{state.result.message}</p>
          <ul className="space-y-1">
            {PERMISSIONS.map(({ key, label }) => (
              <li key={key} className="flex flex-wrap items-center gap-2">
                <span>{label}</span>
                <Badge variant={state.result[key] ? 'success' : 'error'}>
                  {state.result[key] ? 'Sí' : 'No'}
                </Badge>
              </li>
            ))}
            <li className="flex flex-wrap items-center gap-2">
              <span>Comentar pull requests</span>
              <Badge>No verificado</Badge>
              <span className="text-sm text-text-600">
                No se puede comprobar el permiso de escritura sin escribir en GitHub.
              </span>
            </li>
          </ul>
        </div>
      )}
      <div
        className={`flex flex-wrap items-center gap-3 ${
          floating ? 'fixed bottom-2 right-3 justify-end rounded-xl bg-background-50' : ''
        }`}
      >
        {actions}
        <Button variant="github" onClick={check} disabled={state.status === 'checking'}>
          <GitHubIcon />
          Verificar acceso a GitHub
        </Button>
        {state.status === 'checking' && <Spinner label="Verificando…" />}
      </div>
    </div>
  );
}
