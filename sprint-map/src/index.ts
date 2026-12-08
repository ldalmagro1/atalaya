import { listenLocal, openDatabase, resolveSecretEnv } from '@atalaya/core';
import { buildApp } from './app.js';
import { REPO_ROOT, loadConfig, loadEnvFile } from './config.js';
import { migrate } from './db.js';
import { createGatewayClient } from './gateway-client.js';
import { createJiraAccess } from './jira.js';

loadEnvFile();
// Solo los secretos de este servicio, del almacén elegido con SECRETS_BACKEND (ATAL-94).
const config = loadConfig(
  await resolveSecretEnv(['INTERNAL_TOKEN', 'JIRA_API_TOKEN'], { root: REPO_ROOT }),
);

const db = openDatabase({ path: config.dbPath });
migrate(db);

const gateway = createGatewayClient({
  baseUrl: config.gatewayUrl,
  internalToken: config.internalToken,
});
const app = buildApp({
  internalToken: config.internalToken,
  gateway,
  jira: createJiraAccess({
    db,
    gateway,
    apiToken: config.jiraApiToken,
    maxPages: config.jiraMaxPages,
    cacheTtlSeconds: config.jiraCacheTtlSeconds,
  }),
  db,
});

app.addHook('onClose', async () => {
  db.close();
});

await listenLocal(app, config.port);
