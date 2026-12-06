-- Cambios propuestos sobre el backlog de Jira y su historial (ATAL-49). Una fila por ChangeSet:
-- las operaciones (con su antes y después) y el resultado de cada una, en JSON.
CREATE TABLE gateway_backlog_changes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  repo_id INTEGER NOT NULL REFERENCES gateway_repos (id) ON DELETE CASCADE,
  origin_tool TEXT NOT NULL,
  title TEXT NOT NULL,
  summary TEXT,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'applied', 'partially_applied', 'failed', 'undone', 'discarded')),
  ops_json TEXT NOT NULL,
  results_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  applied_at TEXT,
  undone_at TEXT
);

CREATE INDEX gateway_backlog_changes_repo
  ON gateway_backlog_changes (repo_id, id DESC);
