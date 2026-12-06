-- Estado `applying` para los cambios al backlog (ATAL-49, FIX-03): mientras se aplica, el resultado
-- de cada operación se guarda apenas termina, y un corte del gateway se resuelve al arrancar.
-- SQLite no cambia un CHECK: se reconstruye la tabla con el estado nuevo y se copian las filas.
CREATE TABLE gateway_backlog_changes_nueva (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  repo_id INTEGER NOT NULL REFERENCES gateway_repos (id) ON DELETE CASCADE,
  origin_tool TEXT NOT NULL,
  title TEXT NOT NULL,
  summary TEXT,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN (
      'pending', 'applying', 'applied', 'partially_applied', 'failed', 'undone', 'discarded'
    )),
  ops_json TEXT NOT NULL,
  results_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  applied_at TEXT,
  undone_at TEXT
);

INSERT INTO gateway_backlog_changes_nueva
  (id, repo_id, origin_tool, title, summary, status, ops_json, results_json, created_at,
   applied_at, undone_at)
  SELECT id, repo_id, origin_tool, title, summary, status, ops_json, results_json, created_at,
         applied_at, undone_at
  FROM gateway_backlog_changes;

DROP TABLE gateway_backlog_changes;

ALTER TABLE gateway_backlog_changes_nueva RENAME TO gateway_backlog_changes;

CREATE INDEX gateway_backlog_changes_repo
  ON gateway_backlog_changes (repo_id, id DESC);
