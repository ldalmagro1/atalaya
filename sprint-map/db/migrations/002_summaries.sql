-- Resúmenes del contenido de cada sprint (ATAL-80). Uno nuevo no borra los anteriores: el último
-- es el de mayor id. Sin claves foráneas hacia tablas de otro servicio.
CREATE TABLE sprintmap_summaries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  repo TEXT NOT NULL,
  sprint_id TEXT NOT NULL,
  sprint_name TEXT NOT NULL,
  created_at TEXT NOT NULL,
  reported_model TEXT,
  summary TEXT NOT NULL,
  risks_json TEXT NOT NULL,
  suggestions_json TEXT NOT NULL,
  issues_json TEXT NOT NULL
);
CREATE INDEX sprintmap_idx_summaries_repo_sprint ON sprintmap_summaries(repo, sprint_id, id);
