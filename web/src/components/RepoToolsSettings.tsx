import { useState } from 'react';
import type { FormEvent } from 'react';
import type { RepoDetailView, ResolvedToolConfig, SettingsError } from '@atalaya/contracts';
import { ApiRequestError, api } from '../api/client';
import { describeApiError } from '../api/errorMessages';
import { usePlatform } from '../hooks/usePlatform';
import { isHidden, webTools } from '../tools/registry';
import { Button } from './Button';
import { ErrorBox } from './ErrorBox';
import { Notice } from './Notice';
import { SettingsSection } from './SettingsSection';
import { Spinner } from './Spinner';
import { Switch } from './Switch';
import { buttonClass } from './buttonClass';

interface Actions {
  onSaved: () => void;
  /** Vuelve a leer el repositorio, para saber si un servicio caído ya responde. */
  onRetry: () => void;
}

/** Una entrada por herramienta registrada en el gateway. */
export function RepoToolsSettings({ repo, onSaved, onRetry }: { repo: RepoDetailView } & Actions) {
  const { tools, health } = usePlatform();
  const resolved = repo.toolsResolved;
  const manifests = new Map((tools.data?.tools ?? []).map((tool) => [tool.id, tool]));
  // `GET /api/tools` omite las que no responden: esas solo vienen en el detalle del repo.
  const ids = [...new Set([...manifests.keys(), ...Object.keys(resolved ?? {})])].filter(
    (id) => !isHidden(id),
  );

  return (
    <SettingsSection title="Herramientas">
      {!resolved ? (
        <Notice variant="warning">
          El gateway no informó la configuración de las herramientas.
        </Notice>
      ) : tools.loading && !tools.data ? (
        <Spinner label="Cargando las herramientas…" />
      ) : (
        <ul className="divide-y divide-background-300">
          {ids.map((toolId) => {
            const config = resolved[toolId];
            if (!config) return null;
            return (
              <li key={toolId} className="py-3 first:pt-0 last:pb-0">
                <ToolSettings
                  // Al volver el servicio cambian sus settings: el formulario empieza de nuevo.
                  key={`${toolId}:${config.unavailable ?? false}`}
                  repo={repo}
                  toolId={toolId}
                  name={manifests.get(toolId)?.name ?? toolId}
                  description={manifests.get(toolId)?.description}
                  config={config}
                  onSaved={onSaved}
                  onRetry={() => {
                    onRetry();
                    tools.reload();
                    health.reload();
                  }}
                />
              </li>
            );
          })}
        </ul>
      )}
    </SettingsSection>
  );
}

/** Un objeto vacío no tiene nada que mostrar. */
const hasSettings = (settings: unknown) => JSON.stringify(settings) !== '{}';

type Result =
  { status: 'saved' } | { status: 'failed'; message: string; errors: SettingsError[] } | null;

function ToolSettings({
  repo,
  toolId,
  name,
  description,
  config,
  onSaved,
  onRetry,
}: {
  repo: RepoDetailView;
  toolId: string;
  name: string;
  description?: string;
  config: ResolvedToolConfig;
} & Actions) {
  const [saved, setSaved] = useState({ enabled: config.enabled, settings: config.settings });
  const [enabled, setEnabled] = useState(config.enabled);
  const [settings, setSettings] = useState<unknown>(config.settings);
  const [result, setResult] = useState<Result>(null);
  const [saving, setSaving] = useState(false);

  const unavailable = config.unavailable === true;
  const dirty =
    enabled !== saved.enabled || JSON.stringify(settings) !== JSON.stringify(saved.settings);
  const Form = webTools.find((tool) => tool.toolId === toolId)?.SettingsComponent;
  const errors = result?.status === 'failed' ? result.errors : [];
  // Con formulario propio, cada error va junto a su campo; los del conjunto no tienen uno.
  const listed = Form ? errors.filter((error) => error.path === '') : errors;

  const save = async (event: FormEvent) => {
    event.preventDefault();
    setResult(null);
    setSaving(true);
    try {
      // Si el formulario entrega algo que no es un objeto, lo rechaza el gateway.
      const updated = await api.saveRepoTool(repo.id, toolId, { enabled, settings });
      // El servicio devuelve los valores normalizados.
      const section = updated.config.tools[toolId] ?? { enabled, settings: {} };
      setSaved(section);
      setEnabled(section.enabled);
      setSettings(section.settings);
      setResult({ status: 'saved' });
      onSaved();
    } catch (reason) {
      setResult({
        status: 'failed',
        message: describeApiError(reason),
        errors: reason instanceof ApiRequestError ? (reason.settingsErrors ?? []) : [],
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-3">
      <div>
        <h3 className="text-base">{name}</h3>
        {description && <p className="text-sm text-text-600">{description}</p>}
      </div>
      {unavailable && (
        <Notice
          variant="warning"
          action={
            <Button variant="secondary" onClick={onRetry}>
              Reintentar
            </Button>
          }
        >
          El servicio de esta herramienta no responde: no se puede cambiar su configuración.
        </Notice>
      )}
      <form onSubmit={save} noValidate aria-label={`Configuración de ${name}`}>
        <fieldset disabled={unavailable || saving} className="min-w-0 space-y-3">
          <Switch
            label={`${enabled ? 'Habilitado' : 'No habilitado'} para ${repo.name}`}
            checked={enabled}
            onChange={(next) => {
              setEnabled(next);
              setResult(null);
            }}
          />
          {Form ? (
            <Form
              repo={repo}
              settings={settings}
              onChange={(next) => {
                setSettings(next);
                setResult(null);
              }}
              errors={errors}
            />
          ) : (
            hasSettings(settings) && <ReadOnlySettings settings={settings} />
          )}
          {result?.status === 'failed' && (
            <ErrorBox title="No se pudo guardar">
              <p>{result.message}</p>
              {listed.length > 0 && (
                <ul className="mt-1 list-disc pl-5">
                  {listed.map((error) => (
                    <li key={`${error.path}:${error.message}`}>
                      {error.path && <span className="font-mono text-sm">{error.path}: </span>}
                      {error.message}
                    </li>
                  ))}
                </ul>
              )}
            </ErrorBox>
          )}
          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" disabled={!dirty}>
              Guardar
            </Button>
            {saving && <Spinner label="Guardando…" />}
            {result?.status === 'saved' && (
              <p role="status" className="text-text-800">
                Configuración guardada.
              </p>
            )}
          </div>
        </fieldset>
      </form>
    </div>
  );
}

/**
 * Los settings de una herramienta sin formulario, plegados. Usa `details`, que se puede abrir
 * aunque el formulario esté deshabilitado.
 */
function ReadOnlySettings({ settings }: { settings: unknown }) {
  return (
    <details className="group space-y-2">
      <summary className={buttonClass('secondary', 'cursor-pointer list-none', 'small')}>
        <span className="group-open:hidden">Mostrar JSON</span>
        <span className="hidden group-open:inline">Ocultar JSON</span>
      </summary>
      <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-xl border border-background-300 bg-background-50 p-3 font-mono text-sm text-text-800">
        {JSON.stringify(settings, null, 2)}
      </pre>
    </details>
  );
}
