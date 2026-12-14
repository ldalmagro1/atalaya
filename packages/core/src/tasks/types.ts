import type {
  RepoConfig,
  SprintHistory,
  TaskAssignee,
  TaskBoard,
  TaskIssue,
  TaskIssueChanges,
  TaskIssueDraft,
  TaskLink,
  TaskQuery,
  TaskSearchOptions,
  TaskSearchResult,
  TaskSprint,
  TaskSprintState,
  TaskStatus,
} from '@atalaya/contracts';

/**
 * Única puerta de las herramientas al backlog: no saben si detrás hay Jira u otro proveedor.
 * Cada operación recibe la configuración del repositorio y falla con `AppError`.
 *
 * Las operaciones de escritura (ATAL-49) no las llama ninguna herramienta: solo el servicio de
 * cambios del gateway, tras la confirmación del usuario en la web.
 */
export interface TaskProvider {
  // Lectura de issues (ATAL-46).
  searchIssues(
    config: RepoConfig,
    query: TaskQuery,
    options?: TaskSearchOptions,
  ): Promise<TaskSearchResult>;
  getIssue(config: RepoConfig, key: string): Promise<TaskIssue>;

  // Tableros y sprints (ATAL-47).
  listBoards(config: RepoConfig): Promise<TaskBoard[]>;
  listSprints(config: RepoConfig, options?: { state?: TaskSprintState }): Promise<TaskSprint[]>;
  getSprintIssues(config: RepoConfig, sprintId: string): Promise<TaskIssue[]>;
  /**
   * Los últimos `lastClosed` sprints cerrados (por defecto 10), o solo los de `sprintIds` si se
   * da (los pide la caché). `onCalls` recibe al terminar cuántos pedidos se hicieron a Jira.
   */
  getSprintHistory(
    config: RepoConfig,
    options?: { lastClosed?: number; onCalls?: (calls: number) => void; sprintIds?: string[] },
  ): Promise<SprintHistory[]>;

  // Lo que ofrece una edición (ATAL-78).
  listAssignableUsers(config: RepoConfig): Promise<TaskAssignee[]>;
  /** Los estados a los que el issue puede pasar desde el que tiene ahora. */
  listTransitions(config: RepoConfig, key: string): Promise<TaskStatus[]>;

  // Escritura (ATAL-49): solo desde la web, con vista previa y confirmación.
  createIssue(config: RepoConfig, draft: TaskIssueDraft): Promise<TaskIssue>;
  updateIssue(config: RepoConfig, key: string, changes: TaskIssueChanges): Promise<void>;
  createLink(config: RepoConfig, key: string, link: TaskLink): Promise<void>;
  deleteLink(config: RepoConfig, key: string, link: TaskLink): Promise<void>;
  moveIssuesToSprint(config: RepoConfig, sprintId: string, keys: string[]): Promise<void>;
  moveIssuesToBacklog(config: RepoConfig, keys: string[]): Promise<void>;
  transitionIssue(config: RepoConfig, key: string, statusName: string): Promise<void>;
}
