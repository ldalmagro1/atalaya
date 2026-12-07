import { resolve } from 'node:path';
import {
  listenLocal,
  openDatabase,
  resolveSecretEnv,
  runCoreMigrations,
  runMigrations,
} from '@atalaya/core';
import { allowedHosts, buildApp } from './app.js';
import { REPO_ROOT, loadConfig, loadEnvFile } from './config.js';
import { registeredTools } from './tools.config.js';

loadEnvFile();

let config: ReturnType<typeof loadConfig>;
try {
  // Los secretos salen del almacén elegido con SECRETS_BACKEND (ATAL-94); `config.ts` sigue
  // leyendo y validando una sola vez, ahora sobre este entorno.
  const env = await resolveSecretEnv(
    ['INTERNAL_TOKEN', 'GITHUB_TOKEN', 'JIRA_API_TOKEN', 'JIRA_OAUTH_CLIENT_SECRET'],
    { root: REPO_ROOT },
  );
  config = loadConfig(env);
} catch (error) {
  console.error(error instanceof Error ? error.message : 'Configuración inválida del gateway');
  process.exit(1);
}

const db = openDatabase({ path: config.dbPath });
runCoreMigrations(db);
runMigrations({
  db,
  service: 'gateway',
  prefix: 'gateway_',
  dir: resolve(import.meta.dirname, '..', 'db', 'migrations'),
});

const app = await buildApp({
  db,
  internalToken: config.internalToken,
  tools: registeredTools(config),
  githubToken: config.githubToken,
  jira: config.jira,
  jiraOAuth: config.jiraOAuth,
  jiraLimits: config.jiraLimits,
  installDir: REPO_ROOT,
  webDir: config.webDir,
  allowedHosts: allowedHosts(config.port),
  access: config.access,
  allowedOrigins: config.allowedOrigins,
  updateRepo: config.updateRepo,
  updateTime: config.updateTime,
});
app.addHook('onClose', async () => {
  db.close();
});

if (config.jiraOAuthIncomplete) {
  app.log.warn(
    'Jira OAuth sin activar: JIRA_OAUTH_CLIENT_ID y JIRA_OAUTH_CLIENT_SECRET van las dos o ninguna.',
  );
}

await listenLocal(app, config.port);
