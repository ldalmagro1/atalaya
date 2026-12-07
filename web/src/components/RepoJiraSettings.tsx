import { useId, useState } from 'react';
import type { FormEvent } from 'react';
import { JiraProjectKey, defaultJiraConfig, type Repo } from '@atalaya/contracts';
import { api } from '../api/client';
import { describeApiError } from '../api/errorMessages';
import { useAsync } from '../hooks/useAsync';
import { usePlatform } from '../hooks/usePlatform';
import { Button } from './Button';
import { JiraConnectionPanel } from './JiraConnectionPanel';
import { Notice } from './Notice';
import { RepoJiraOptions } from './RepoJiraOptions';
import { SettingsSection } from './SettingsSection';
import { Spinner } from './Spinner';
import { fieldClass } from './fieldClass';

const FORMAT_ERROR =
  'Usa al menos dos caracteres: una letra mayúscula y luego mayúsculas o números, por ejemplo DEMO.';

/**
 * Vínculo del repositorio con un proyecto de Jira. Una clave solo se guarda después de
 * verificarla; desvincular no necesita que Jira responda.
 */
export function RepoJiraSettings({ repo, onSaved }: { repo: Repo; onSaved: () => void }) {
  const { health } = usePlatform();
  const inputId = useId();
  const errorId = useId();
  const [jira, setJira] = useState(repo.config.jira);
  const linked = jira?.projectKey ?? null;
  const [value, setValue] = useState(linked ?? '');
  const [verified, setVerified] = useState<{ key: string; message: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [busy, setBusy] = useState<'checking' | 'saving' | null>(null);
  const key = value.trim();
  const connection = useAsync((signal) => api.jiraConnection(signal));

  const clearResult = () => {
    setVerified(null);
    setError(null);
    setDone(null);
  };

  const verify = async (event: FormEvent) => {
    event.preventDefault();
    clearResult();
    if (!JiraProjectKey.safeParse(key).success) {
      setError(FORMAT_ERROR);
      return;
    }
    setBusy('checking');
    try {
      const result = await api.checkJira(repo.id, key);
      setVerified({ key, message: result.message });
    } catch (reason) {
      setError(describeApiError(reason));
    } finally {
      setBusy(null);
    }
  };

  const save = async (projectKey: string | null) => {
    clearResult();
    setBusy('saving');
    try {
      // La ruta reemplaza la config entera: se relee para no pisar lo guardado entretanto.
      const { config } = await api.repo(repo.id);
      // Tablero, estados y escritura son de un proyecto: con otra clave se empieza de nuevo.
      const next =
        projectKey === null
          ? null
          : config.jira?.projectKey === projectKey
            ? config.jira
            : defaultJiraConfig(projectKey);
      await api.saveRepoConfig(repo.id, { ...config, jira: next });
      setJira(next);
      setValue(projectKey ?? '');
      setDone(projectKey === null ? 'Proyecto desvinculado.' : 'Proyecto vinculado.');
      onSaved();
    } catch (reason) {
      setError(describeApiError(reason));
    } finally {
      setBusy(null);
    }
  };

  const unlink = linked !== null && (
    <Button variant="ghost" onClick={() => void save(null)} disabled={busy !== null}>
      Desvincular
    </Button>
  );
  /** `undefined` mientras se averigua y `null` si no se pudo. */
  const configured = health.error ? null : health.data?.jiraConfigured;

  return (
    <SettingsSection title="Jira">
      <p className="text-text-600">
        {linked ? (
          <>
            Proyecto vinculado: <strong className="font-bold text-text-900">{linked}</strong>
          </>
        ) : (
          'Sin proyecto vinculado.'
        )}
      </p>

      {connection.data && (
        <JiraConnectionPanel
          repoId={repo.id}
          connection={connection.data}
          onChange={() => {
            clearResult();
            connection.reload();
            health.reload();
          }}
        />
      )}

      {configured === undefined && <Spinner label="Comprobando la configuración de Jira…" />}
      {configured === null && (
        <Notice variant="warning">No se pudo saber si Jira está configurado en el gateway.</Notice>
      )}
      {configured === false && !connection.data?.oauthAvailable && (
        <Notice variant="warning">
          <span className="font-bold">Falta configurar Jira.</span> Define{' '}
          <span className="font-mono text-sm">JIRA_BASE_URL</span>,{' '}
          <span className="font-mono text-sm">JIRA_EMAIL</span> y{' '}
          <span className="font-mono text-sm">JIRA_API_TOKEN</span> en el{' '}
          <span className="font-mono text-sm">.env</span> y reinicia el gateway.
        </Notice>
      )}

      {configured ? (
        <form onSubmit={verify} noValidate className="space-y-2">
          <label htmlFor={inputId} className="block font-bold">
            Clave del proyecto
          </label>
          <div className="flex flex-wrap gap-2">
            <input
              id={inputId}
              type="text"
              value={value}
              onChange={(event) => {
                setValue(event.target.value);
                clearResult();
              }}
              readOnly={busy !== null}
              placeholder="DEMO"
              autoComplete="off"
              spellCheck={false}
              aria-invalid={error !== null}
              aria-describedby={error ? errorId : undefined}
              className={`${fieldClass} min-w-0 flex-1`}
            />
            <Button type="submit" variant="secondary" disabled={busy !== null || key === ''}>
              Verificar
            </Button>
            <Button
              onClick={() => void save(key)}
              disabled={busy !== null || verified?.key !== key || key === linked}
            >
              Guardar
            </Button>
            {unlink}
          </div>
          <p className="text-sm text-text-600">Verifica la clave para poder guardarla.</p>
        </form>
      ) : (
        unlink
      )}

      {busy && <Spinner label={busy === 'checking' ? 'Verificando…' : 'Guardando…'} />}
      {error && (
        <p id={errorId} role="alert" className="font-bold text-text-900">
          {error}
        </p>
      )}
      {verified && <Notice variant="success">{verified.message}</Notice>}
      {done && <Notice variant="success">{done}</Notice>}

      {configured && jira && (
        <RepoJiraOptions
          key={`${jira.projectKey}:${connection.data?.mode}:${connection.data?.status}`}
          repoId={repo.id}
          initial={jira}
          onSaved={(updated) => {
            setJira(updated);
            // Habilitar la escritura puede dejar la conexión corta de permisos.
            connection.reload();
            onSaved();
          }}
        />
      )}
    </SettingsSection>
  );
}
