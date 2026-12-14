export const CORE_PACKAGE = '@atalaya/core';

export {
  AppError,
  registerErrorHandling,
  type ErrorBody,
  type ErrorDetails,
} from './lib/errors.js';
export { openDatabase, type Db, type OpenDatabaseOptions } from './db/open.js';
export { runMigrations, type RunMigrationsOptions } from './db/migrate.js';
export { runCoreMigrations } from './db/core-migrations.js';
export { MigrationError } from './db/validate-migration.js';
export {
  createServiceApp,
  INTERNAL_TOKEN_HEADER,
  requireInternalToken,
  type CreateServiceAppOptions,
  type ServiceManifest,
} from './service/create-service-app.js';
export { parseServiceMcp, toolInputSchema, type McpToolRegistration } from './service/mcp.js';
export { settingsValidator, type Settings, type SettingsValidator } from './service/settings.js';
export { listenLocal, LOCAL_HOST } from './service/listen-local.js';
export {
  createGitHubClient,
  type CreateGitHubClientOptions,
  type GitHubApi,
} from './github/client.js';
export {
  classifyGitHubError,
  translateGitHubError,
  type GitHubErrorKind,
} from './github/errors.js';
export { checkRepoAccess, getAuthStatus } from './github/check.js';
export { compareWithBranch, type BranchComparison } from './github/compare.js';
export { GitHubRepoProvider, MAX_BLOB_BYTES } from './github/repo-provider.js';
export type {
  BranchSummary,
  CappedList,
  CommitSummary,
  InlineComment,
  PullDetail,
  PullFile,
  PullRequestSummary,
  PullSummary,
  RepoProvider,
  RepoRef,
  RepoTree,
  TreeFile,
} from './github/types.js';
export {
  JIRA_READ_SCOPES,
  JIRA_WRITE_SCOPES,
  JiraAuthError,
  jiraReconnectError,
  type JiraOAuthAuth,
} from './jira/auth.js';
export {
  createJiraProvider,
  jiraOAuthApiUrl,
  type CreateJiraProviderOptions,
  type JiraFetch,
} from './jira/client.js';
export {
  createCachedTaskReader,
  DEFAULT_CACHE_TTL_SECONDS,
  type CachedHistoryOptions,
  type CachedTaskReader,
  type CachedTaskReaderOptions,
} from './jira/cached-reader.js';
export { IssueCreatedError, translateJiraStatus } from './jira/errors.js';
export { checkJiraProject } from './jira/check.js';
export type { JiraProject, JiraProvider, JiraSetup } from './jira/types.js';
export {
  createDelegatedTaskProvider,
  createTaskProvider,
  type DelegatedTaskProviderOptions,
  type TaskFetch,
} from './tasks/provider.js';
export type { TaskProvider } from './tasks/types.js';
export {
  createTaskAccess,
  explainApiTokenError,
  type TaskAccessOptions,
  type TaskApiToken,
  type TaskCredentialsSource,
  type WithTaskReader,
} from './tasks/access.js';
export { readIssuesByKeys, type IssuesByKeys } from './tasks/read-by-keys.js';
export {
  createEnvSecretStore,
  createMachineSecretStore,
  createMachineStore,
  createOsSecretStore,
  createPowerShellDpapi,
  createSecretStore,
  installationId,
  loadKeyring,
  machineStoreDir,
  parseSecretName,
  powershellPath,
  readBackend,
  resolveSecretEnv,
  SECRET_NAMES,
  SECRETS_BACKENDS,
  SecretStoreError,
  type Dpapi,
  type Keyring,
  type KeyringEntry,
  type MachineSecretStoreOptions,
  type OsSecretStoreOptions,
  type PowerShellRunner,
  type SecretName,
  type SecretsBackend,
  type SecretsOptions,
  type SecretStore,
} from './secrets/index.js';
