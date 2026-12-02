import type {
  ClaudeManifest,
  GitHubStatus,
  HealthResponse,
  RepoListResponse,
  ToolsResponse,
} from '@atalaya/contracts';
import { api } from '../api/client';
import { describeApiError } from '../api/errorMessages';
import { CheckList, type Check } from '../components/CheckList';
import { Notice } from '../components/Notice';
import { Spinner } from '../components/Spinner';
import { SubpageHeader } from '../components/SubpageHeader';
import { useAsync } from '../hooks/useAsync';

/** Un pedido que, si falla, no hace caer al resto del chequeo. */
type Outcome<T> = { data: T; error: null } | { data: null; error: Error };

function attempt<T>(request: Promise<T>): Promise<Outcome<T>> {
  return request.then(
    (data) => ({ data, error: null }),
    (error: Error) => ({ data: null, error }),
  );
}

interface Results {
  at: Date;
  elapsedMs: number;
  health: Outcome<HealthResponse>;
  tools: Outcome<ToolsResponse>;
  github: Outcome<GitHubStatus>;
  claude: Outcome<ClaudeManifest>;
  repos: Outcome<RepoListResponse>;
}

async function runChecks(signal: AbortSignal): Promise<Results> {
  const started = performance.now();
  const health = await attempt(api.health(signal));
  const elapsedMs = Math.round(performance.now() - started);
  const [tools, github, claude, repos] = await Promise.all([
    attempt(api.tools(signal)),
    attempt(api.githubStatus(signal)),
    attempt(api.claudeManifest(signal)),
    attempt(api.repos(signal)),
  ]);
  return { at: new Date(), elapsedMs, health, tools, github, claude, repos };
}

function gatewayCheck({ health, elapsedMs }: Results): Check {
  return {
    name: 'Gateway',
    validates: 'Que el punto de entrada de la plataforma responda su chequeo de salud.',
    result: health.error ? 'fail' : 'ok',
    detail: health.error ? describeApiError(health.error) : `Respondió en ${elapsedMs} ms.`,
  };
}

function toolChecks({ health, tools }: Results): Check[] {
  return (health.data?.tools ?? []).map((tool) => {
    const info = tools.data?.tools.find((other) => other.id === tool.id);
    return {
      name: `Herramienta: ${info?.name ?? tool.id}`,
      validates: 'Que el servicio responda su salud y declare un manifiesto válido.',
      result: tool.ok ? 'ok' : 'fail',
      detail: tool.ok
        ? `Responde. Versión ${tool.version ?? 'sin informar'}.`
        : 'No responde o su manifiesto no es válido.',
    };
  });
}

function reposCheck({ repos }: Results): Check {
  const base = {
    name: 'Base de datos y repositorios',
    validates: 'Que el gateway pueda leer su base y listar los repositorios agregados.',
  };
  if (repos.error) return { ...base, result: 'fail', detail: describeApiError(repos.error) };
  return { ...base, result: 'ok', detail: `Repositorios agregados: ${repos.data.repos.length}.` };
}

function githubCheck({ github }: Results): Check {
  const base = {
    name: 'GitHub',
    validates: 'Que haya un GITHUB_TOKEN configurado y que GitHub lo acepte.',
    github: true,
  };
  if (github.error) return { ...base, result: 'fail', detail: describeApiError(github.error) };
  const { configured, valid, login } = github.data;
  if (!configured) {
    return { ...base, result: 'warning', detail: 'Falta definir GITHUB_TOKEN en el .env.' };
  }
  return {
    ...base,
    result: valid ? 'ok' : 'fail',
    detail: valid ? `Token válido, de la cuenta ${login}.` : 'GitHub rechazó el token.',
  };
}

function jiraCheck(health: HealthResponse): Check {
  return {
    name: 'Jira',
    validates: 'Que estén las tres variables de Jira. No se prueba la conexión.',
    result: health.jiraConfigured ? 'ok' : 'info',
    detail: health.jiraConfigured
      ? 'Configurado.'
      : 'No está configurado. Por ahora ninguna herramienta lo necesita.',
  };
}

function claudeCheck({ claude }: Results): Check {
  const base = {
    name: 'Claude (MCP)',
    validates: 'Que se pueda leer lo que las herramientas exponen a Claude. No prueba tu sesión.',
  };
  if (claude.error) return { ...base, result: 'fail', detail: describeApiError(claude.error) };
  const tools = claude.data.groups.reduce((total, group) => total + group.tools.length, 0);
  const prompts = claude.data.groups.reduce((total, group) => total + group.prompts.length, 0);
  return {
    ...base,
    result: tools + prompts > 0 ? 'ok' : 'info',
    detail: `Herramientas expuestas: ${tools}. Prompts: ${prompts}.`,
  };
}

/** Sin la salud del gateway no tiene sentido mostrar el resto. */
function checksOf(results: Results): Check[] {
  const { health } = results;
  if (health.error) return [gatewayCheck(results)];
  return [
    gatewayCheck(results),
    ...toolChecks(results),
    reposCheck(results),
    githubCheck(results),
    jiraCheck(health.data),
    claudeCheck(results),
  ];
}

function Summary({ checks, at }: { checks: Check[]; at: Date }) {
  const count = (result: Check['result']) =>
    checks.filter((check) => check.result === result).length;
  const failed = count('fail');
  const warnings = count('warning');
  const title =
    failed > 0
      ? `Chequeos con falla: ${failed}.`
      : warnings > 0
        ? `Chequeos para revisar: ${warnings}.`
        : 'La plataforma está en orden.';
  return (
    <Notice variant={failed > 0 ? 'error' : warnings > 0 ? 'warning' : 'success'}>
      <span className="font-bold">{title}</span> Comprobado a las {at.toLocaleTimeString('es-AR')}.
    </Notice>
  );
}

export function PlatformStatusPage() {
  const results = useAsync(runChecks);
  const checks = results.data && checksOf(results.data);

  return (
    <>
      <SubpageHeader
        title="Estado de la plataforma"
        refresh={{ run: results.reload, running: results.loading }}
      />
      {results.data && checks ? (
        <div className="space-y-3" aria-busy={results.loading}>
          <Summary checks={checks} at={results.data.at} />
          <CheckList checks={checks} />
        </div>
      ) : (
        <Spinner label="Comprobando el estado de la plataforma…" />
      )}
    </>
  );
}
