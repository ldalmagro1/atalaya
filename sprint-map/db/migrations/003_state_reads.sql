-- Lo que leyó get_sprint_state por última vez en cada sprint (ATAL-80). Solo lo escribe esa
-- herramienta, así que el resumen guarda las historias que Claude vio y no las de otra lectura.
CREATE TABLE sprintmap_state_reads (
  repo TEXT NOT NULL,
  sprint_id TEXT NOT NULL,
  read_at TEXT NOT NULL,
  sprint_name TEXT NOT NULL,
  issues_json TEXT NOT NULL,
  known_keys_json TEXT NOT NULL,
  PRIMARY KEY (repo, sprint_id)
);
