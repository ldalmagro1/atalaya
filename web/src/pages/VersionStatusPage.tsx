import type { UpdaterStatus, VersionState, VersionStatus } from '@atalaya/contracts';
import { api } from '../api/client';
import { describeApiError } from '../api/errorMessages';
import { CheckList, type Check } from '../components/CheckList';
import { Notice, type NoticeVariant } from '../components/Notice';
import { Spinner } from '../components/Spinner';
import { SubpageHeader } from '../components/SubpageHeader';
import { useAsync } from '../hooks/useAsync';
import { usePlatform } from '../hooks/usePlatform';

const short = (commit: string) => commit.slice(0, 7);
const when = (date: string | null) =>
  date ? new Date(date).toLocaleString('es-AR') : 'sin registro';

const summaries = (
  updateTime: string | null,
): Record<VersionState, { variant: NoticeVariant; title: string; text: string }> => ({
  'up-to-date': {
    variant: 'success',
    title: 'Está al día.',
    text: 'La versión instalada es la última de main.',
  },
  pending: {
    variant: 'info',
    title: 'Hay cambios por instalar.',
    text: `Se instalan en la próxima corrida${updateTime ? `: a las ${updateTime}` : ' diaria'} o, si el equipo no estaba disponible, apenas vuelva.`,
  },
  overdue: {
    variant: 'warning',
    title: 'Quedó atrasada.',
    text: 'Hay cambios que ya deberían estar instalados.',
  },
  failed: {
    variant: 'error',
    title: 'La última actualización falló.',
    text: 'Quedó la versión anterior. Para reintentar, corre «npm run actualizar».',
  },
  updating: {
    variant: 'info',
    title: 'Se está actualizando.',
    text: 'Repite el chequeo en unos minutos.',
  },
  diverged: {
    variant: 'warning',
    title: 'La versión instalada no coincide con main.',
    text: 'Tiene commits que no están en main.',
  },
  unknown: {
    variant: 'warning',
    title: 'No se pudo comprobar.',
    text: 'Revisa el detalle de abajo.',
  },
});

const outcomes: Record<string, string> = {
  actualizada: 'se instaló una versión nueva',
  'sin-cambios': 'no había cambios',
  omitida: 'se omitió',
  revertida: 'falló y quedó la versión anterior',
  error: 'terminó con error',
};

function installedCheck({ installed, updater }: VersionStatus): Check {
  return {
    name: 'Versión instalada',
    validates: updater
      ? 'El último commit que el actualizador instaló y comprobó.'
      : 'El commit del código: esta instalación no tiene actualizador (desarrollo).',
    result: installed ? 'ok' : 'fail',
    detail: installed ? <span className="font-mono">{short(installed)}</span> : 'No se pudo leer.',
  };
}

function mainCheck({ remote }: VersionStatus): Check {
  const base = {
    name: 'Comparación con main',
    validates: 'Qué hay en la rama main de GitHub que falte en la instalación.',
    github: true,
  };
  if (!remote.ok) return { ...base, result: 'fail', detail: remote.message };
  const { head, pending, totalPending } = remote;
  return {
    ...base,
    result: totalPending === 0 ? 'ok' : 'warning',
    detail: (
      <div className="space-y-2">
        <p>
          Última de main: <span className="font-mono">{short(head)}</span>. Commits pendientes:{' '}
          {totalPending}.
        </p>
        {pending.length > 0 && (
          <ul className="space-y-1">
            {pending.map((commit) => (
              <li key={commit.sha} className="break-words">
                <span className="font-mono">{short(commit.sha)}</span> {commit.title}{' '}
                <span className="text-text-600">({when(commit.date)})</span>
              </li>
            ))}
          </ul>
        )}
        {totalPending > pending.length && (
          <p className="text-text-600">Se muestran {pending.length}.</p>
        )}
      </div>
    ),
  };
}

function updaterChecks(updater: UpdaterStatus): Check[] {
  const { lastCheck, stale, lastScheduledRun, lastResult, failedCommit } = updater;
  const bad = lastResult?.result === 'error' || lastResult?.result === 'revertida';
  return [
    {
      name: 'Actualizador',
      validates: 'Que la tarea que revisa cada minuto siga corriendo.',
      result: stale ? 'warning' : 'ok',
      detail: stale
        ? `No revisa desde: ${when(lastCheck)}. Con el ahorro de energía activo, Windows frena la tarea: desactívalo unos minutos.`
        : `Última revisión: ${when(lastCheck)}.`,
    },
    {
      name: 'Corrida diaria',
      validates: 'Cuándo fue la última actualización programada.',
      result: 'info',
      detail: `Última corrida: ${when(lastScheduledRun)}.`,
    },
    {
      name: 'Último resultado',
      validates: 'Cómo terminó la última vez que intentó actualizar.',
      result: !lastResult ? 'info' : bad ? 'fail' : 'ok',
      detail: (
        <>
          <p>
            {lastResult
              ? `${when(lastResult.at)}: ${outcomes[lastResult.result] ?? lastResult.result}.`
              : 'Todavía no hay registro.'}
          </p>
          {failedCommit && (
            <p>
              Commit que falló: <span className="font-mono">{short(failedCommit)}</span>.
            </p>
          )}
        </>
      ),
    },
  ];
}

function Report({ status, updateTime }: { status: VersionStatus; updateTime: string | null }) {
  const { variant, title, text } = summaries(updateTime)[status.state];
  return (
    <>
      <Notice variant={variant}>
        <span className="font-bold">{title}</span> {text} Comprobado a las{' '}
        {new Date(status.checkedAt).toLocaleTimeString('es-AR')}.
      </Notice>
      <CheckList
        checks={[
          installedCheck(status),
          mainCheck(status),
          ...(status.updater ? updaterChecks(status.updater) : []),
        ]}
      />
    </>
  );
}

export function VersionStatusPage() {
  const status = useAsync((signal) => api.versionStatus(signal));
  const { instance } = usePlatform();

  return (
    <>
      <SubpageHeader
        title="Versión instalada"
        refresh={{ run: status.reload, running: status.loading }}
      />
      {status.error ? (
        <Notice variant="error">
          <span className="font-bold">No se pudo comprobar la versión.</span>{' '}
          {describeApiError(status.error)}
        </Notice>
      ) : status.data ? (
        <div className="space-y-3" aria-busy={status.loading}>
          <Report status={status.data} updateTime={instance.data?.updateTime ?? null} />
        </div>
      ) : (
        <Spinner label="Comprobando la versión instalada…" />
      )}
    </>
  );
}
