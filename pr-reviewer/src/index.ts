import { createGitHubClient, GitHubRepoProvider, listenLocal, openDatabase } from '@atalaya/core';
import { buildApp } from './app.js';
import { loadConfig, loadEnvFile } from './config.js';
import { migrate } from './db.js';
import { createGatewayClient } from './gateway-client.js';

loadEnvFile();
const config = loadConfig();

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
