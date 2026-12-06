import {
  createGitHubClient,
  GitHubRepoProvider,
  listenLocal,
  openDatabase,
  resolveSecretEnv,
} from '@atalaya/core';
import { buildApp } from './app.js';
import { REPO_ROOT, loadConfig, loadEnvFile } from './config.js';
import { migrate } from './db.js';
import { createGatewayClient } from './gateway-client.js';

loadEnvFile();
// Solo los secretos de este servicio, del almacén elegido con SECRETS_BACKEND (ATAL-94).
const config = loadConfig(
  await resolveSecretEnv(['INTERNAL_TOKEN', 'GITHUB_TOKEN'], { root: REPO_ROOT }),
);

const db = openDatabase({ path: config.dbPath });
migrate(db);

const app = buildApp({
  internalToken: config.internalToken,
  gateway: createGatewayClient({
    baseUrl: config.gatewayUrl,
    internalToken: config.internalToken,
  }),
  repoProvider: config.githubToken
    ? new GitHubRepoProvider(createGitHubClient({ token: config.githubToken }), db)
    : null,
  db,
  maxFileChars: config.maxFileChars,
  warnInputChars: config.warnInputChars,
  webBaseUrl: config.webBaseUrl,
});

app.addHook('onClose', async () => {
  db.close();
});

await listenLocal(app, config.port);
