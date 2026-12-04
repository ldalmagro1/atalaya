import { resolve } from 'node:path';
import {
  createGitHubClient,
  GitHubRepoProvider,
  listenLocal,
  openDatabase,
  runCoreMigrations,
  runMigrations,
} from '@atalaya/core';
import { buildApp } from './app.js';
import { loadConfig, loadEnvFile } from './config.js';
import { createGatewayClient } from './gateway-client.js';

loadEnvFile();
const config = loadConfig();

const db = openDatabase({ path: config.dbPath });
runCoreMigrations(db);
runMigrations({
  db,
  service: 'prreviewer',
  prefix: 'prreviewer_',
  dir: resolve(import.meta.dirname, '..', 'db', 'migrations'),
});

const app = buildApp({
  internalToken: config.internalToken,
  gateway: createGatewayClient({
    baseUrl: config.gatewayUrl,
    internalToken: config.internalToken,
  }),
  repoProvider: config.githubToken
    ? new GitHubRepoProvider(createGitHubClient({ token: config.githubToken }), db)
    : null,
});

app.addHook('onClose', async () => {
  db.close();
});

await listenLocal(app, config.port);
