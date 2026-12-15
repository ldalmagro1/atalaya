import cors from '@fastify/cors';
import Fastify, { type FastifyInstance } from 'fastify';
import {
  AppError,
  createGitHubClient,
  GitHubRepoProvider,
  registerErrorHandling,
  type Db,
  type GitHubApi,
  type JiraFetch,
  type JiraSetup,
} from '@atalaya/core';
import { DEFAULT_UPDATE_TIME, publicOrigin } from '@atalaya/contracts';
import type { JWTVerifyGetKey } from 'jose';
import {
  ACCESS_JWT_HEADER,
  publicHosts,
  createAccessVerifiers,
  registerAccessGuard,
  type AccessConfig,
} from './access.js';
import { AccessAlertStore } from './access-alerts.js';
import { createBacklogEngine, type BacklogJira } from './backlog/engine.js';
import { BacklogChangeStore } from './backlog/store.js';
import { DEFAULT_ALLOWED_ORIGINS, type JiraCredentials, type JiraLimits } from './config.js';
import { createJiraConnection, type JiraOAuthSettings } from './jira/connection.js';
import { createJiraRuntime } from './jira/runtime.js';
import { internalJiraRoutes, jiraConnectionRoutes } from './routes/jira-connection.js';
import { RepoStore } from './repos/repo-store.js';
import { backlogChangeRoutes, internalBacklogRoutes } from './routes/backlog-changes.js';
import { repoToolRoutes } from './routes/repo-tools.js';
import { internalRepoRoutes, repoRoutes } from './routes/repos.js';
import { accessAlertRoutes } from './routes/access-alerts.js';
import { healthRoutes } from './routes/health.js';
import { githubRoutes } from './routes/github.js';
import { jiraRoutes } from './routes/jira.js';
import { McpPresence } from './mcp/presence.js';
import { claudeRoutes } from './routes/claude.js';
import { systemRoutes } from './routes/system.js';
import { mcpRoutes } from './routes/mcp.js';
import { mcpHttpRoutes } from './routes/mcp-http.js';
import { proxyRoutes } from './routes/proxy.js';
import { serveWeb } from './routes/web.js';
import type { ToolEntry } from './tools.config.js';
import { INTERNAL_TOKEN_HEADER, type FetchFn } from './upstream.js';

/**
 * Valores de `Host` que acepta el gateway: el suyo y el de la web de desarrollo (el proxy de Vite
 * reenvía `/api` sin cambiar `Host`). Cualquier otro es un nombre de otro sitio que resuelve a
 * 127.0.0.1 (DNS rebinding) y se rechaza.
 */
export function allowedHosts(port: number): string[] {
  return [`127.0.0.1:${port}`, `localhost:${port}`, '127.0.0.1:5173', 'localhost:5173'];
}

export interface BuildAppOptions {
  internalToken: string;
  tools: ToolEntry[];
  /** Base única, ya migrada (tablas `gateway_` y `core_`). */
  db: Db;
  /** Para inyectar un cliente falso en los tests. */
  fetchFn?: FetchFn;
  /** Token de GitHub; sin él (y sin `octokit`) las rutas de GitHub informan que no está configurado. */
  githubToken?: string | null;
  /** Cliente de GitHub falso para los tests (evita la red). */
  octokit?: GitHubApi;
  /** Credenciales de Jira; sin ellas (y sin `jiraProvider`) `jira/check` responde 503. */
  jira?: JiraCredentials | null;
  /** Proveedor de Jira falso para los tests (evita la red). */
  jiraProvider?: JiraSetup;
  /** App OAuth de Jira (ATAL-96); sin ella no se puede conectar la cuenta. */
  jiraOAuth?: JiraOAuthSettings | null;
  /** Topes de lectura y caché de Jira; por defecto, los de `jira`. */
  jiraLimits?: JiraLimits;
  /** Atlassian falso para los tests: autorización y API. */
  jiraFetch?: JiraFetch;
  /**
   * Lecturas y escrituras de Jira del servicio de cambios al backlog (ATAL-49). Por defecto se
   * arman con `jira`; `null` fuerza «sin credenciales». Los tests inyectan uno falso.
   */
  backlogJira?: BacklogJira | null;
  healthTimeoutMs?: number;
  proxyTimeoutMs?: number;
  /** Valores de `Host` aceptados (ver `allowedHosts`); sin ellos no se comprueba (tests). */
  allowedHosts?: readonly string[] | null;
  /** Cloudflare Access (ADR-004); sin él se rechaza todo pedido que venga de afuera. */
  access?: AccessConfig | null;
  /** Orígenes con CORS (`ALLOWED_ORIGINS`); por defecto los de desarrollo. Con Access se suma el publicado. */
  allowedOrigins?: readonly string[];
  /** Repositorio `{ owner, name }` contra cuyo `main` se compara la versión (`UPDATE_REPO`). */
  updateRepo?: { readonly owner: string; readonly name: string } | null;
  /** Hora de la corrida diaria del actualizador (`UPDATE_TIME`). */
  updateTime?: string;
  /** Claves falsas para los tests; sin ellas se descargan las del equipo de Access. */
  accessKeys?: JWTVerifyGetKey;
  /** Raíz de la instalación cuya versión se informa. */
  installDir?: string | null;
  /** Carpeta de la web compilada (producción); sin ella, la web la sirve Vite. */
  webDir?: string | null;
  /** Nivel de log y destino (los tests capturan los logs con `stream`). */
  logger?: { level?: string; stream?: { write(message: string): void } };
}

/** Arma el gateway: CORS acotado, errores `{ code, message }`, salud, herramientas, proxy y web. */
export async function buildApp(options: BuildAppOptions): Promise<FastifyInstance> {
  const { internalToken, tools, logger, db } = options;
  const store = new RepoStore(db);
  const github =
    options.octokit ??
    (options.githubToken ? createGitHubClient({ token: options.githubToken }) : null);
  const repoProvider = github ? new GitHubRepoProvider(github, db) : null;
  /** El logger nace después; los avisos de la conexión llegan con el gateway andando. */
  let warn: (message: string) => void = () => {};
  const jiraConnection = createJiraConnection({
    db,
    oauth: options.jiraOAuth ?? null,
    apiTokenAvailable: Boolean(options.jira),
    wantsWrite: () => store.anyJiraWriteEnabled(),
    fetchFn: options.jiraFetch,
    warn: (message) => warn(message),
  });
  const liveJira = createJiraRuntime({
    db,
    connection: jiraConnection,
    apiToken: options.jira ?? null,
    limits: options.jiraLimits ?? options.jira ?? undefined,
    fetchFn: options.jiraFetch,
  });
  const jira = () => options.jiraProvider ?? liveJira()?.provider ?? null;
  const backlogJira = (): BacklogJira | null =>
    options.backlogJira !== undefined ? options.backlogJira : (liveJira()?.backlog ?? null);
  const backlogStore = new BacklogChangeStore(db);
  const backlogEngine = createBacklogEngine({
    store: backlogStore,
    repos: store,
    jira: backlogJira,
  });
  if (internalToken.length === 0) throw new Error('internalToken no puede estar vacío');
  const upstream = { fetchFn: options.fetchFn ?? fetch, internalToken };

  const app = Fastify({
    logger: {
      level: logger?.level ?? 'info',
      redact: {
        paths: [
          `req.headers["${INTERNAL_TOKEN_HEADER}"]`,
          'req.headers.authorization',
          'req.headers.cookie',
          `req.headers["${ACCESS_JWT_HEADER}"]`,
          'res.headers["set-cookie"]',
        ],
        censor: '[REDACTED]',
      },
      ...(logger?.stream ? { stream: logger.stream } : {}),
    },
  });

  warn = (message) => app.log.warn(message);
  registerErrorHandling(app);
  const access = options.access ?? null;
  if (options.allowedHosts) {
    const accepted = [
      ...options.allowedHosts,
      ...(access ? publicHosts(access.publicHostname) : []),
    ];
    const hosts = new Set(accepted.map((host) => host.toLowerCase()));
    app.addHook('onRequest', async (request) => {
      if (!hosts.has(request.headers.host?.toLowerCase() ?? '')) {
        throw new AppError('HOST_NOT_ALLOWED', 'Host no permitido.', 403);
      }
    });
  }
  const corsOrigins = [
    ...(options.allowedOrigins ?? DEFAULT_ALLOWED_ORIGINS),
    ...(access ? [publicOrigin(access.publicHostname)] : []),
  ];
  const alerts = new AccessAlertStore(db);
  if (access && !access.allowedEmail) {
    app.log.warn('Falta ACCESS_ALLOWED_EMAIL: el acceso público queda cerrado.');
  }
  await registerAccessGuard(app, createAccessVerifiers(access, options.accessKeys), alerts);
  const mcpOptions = {
    upstream,
    tools,
    healthTimeoutMs: options.healthTimeoutMs ?? 1500,
    proxyTimeoutMs: options.proxyTimeoutMs ?? 30_000,
    presence: new McpPresence(),
  };
  // CORS solo en el contexto de `/api`: la ruta interna no lleva cabeceras CORS.
  await app.register(async (web) => {
    await web.register(cors, {
      origin: corsOrigins,
    });
    await web.register(
      async (api) => {
        await api.register(healthRoutes, {
          upstream,
          tools,
          healthTimeoutMs: options.healthTimeoutMs ?? 1500,
          githubConfigured: github !== null,
          jiraConfigured: () => jira() !== null,
        });
        await api.register(accessAlertRoutes, { alerts });
        await api.register(repoRoutes, {
          store,
          upstream,
          tools,
          manifestTimeoutMs: options.healthTimeoutMs ?? 1500,
          repoProvider,
        });
        await api.register(repoToolRoutes, {
          store,
          upstream,
          tools,
          validateTimeoutMs: options.proxyTimeoutMs ?? 30_000,
        });
        await api.register(githubRoutes, { store, github });
        await api.register(jiraRoutes, { store, jira });
        await api.register(jiraConnectionRoutes, {
          connection: jiraConnection,
          allowedOrigins: corsOrigins,
        });
        await api.register(backlogChangeRoutes, {
          engine: backlogEngine,
          store: backlogStore,
          repos: store,
          allowedOrigins: corsOrigins,
        });
        await api.register(systemRoutes, {
          github,
          installDir: options.installDir ?? null,
          updateRepo: options.updateRepo ?? null,
          updateTime: options.updateTime ?? DEFAULT_UPDATE_TIME,
          publicHostname: access?.publicHostname ?? null,
        });
        await api.register(mcpRoutes, mcpOptions);
        await api.register(claudeRoutes, mcpOptions);
        await api.register(proxyRoutes, {
          upstream,
          tools,
          proxyTimeoutMs: options.proxyTimeoutMs ?? 30_000,
        });
      },
      { prefix: '/api' },
    );
  });

  await app.register(internalRepoRoutes, { store, internalToken });
  await app.register(internalBacklogRoutes, { engine: backlogEngine, internalToken });
  await app.register(internalJiraRoutes, { connection: jiraConnection, internalToken });
  // Fuera de `/api` y sin CORS: lo usa Claude Code, no la web.
  await app.register(mcpHttpRoutes, mcpOptions);
  if (options.webDir) await serveWeb(app, options.webDir);

  return app;
}
