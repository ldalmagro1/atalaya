-- Última instantánea del mapa de cada sprint. Sin claves foráneas hacia tablas de otro servicio.
CREATE TABLE sprintmap_snapshots (
  repo TEXT NOT NULL,
  sprint_id TEXT NOT NULL,
  read_at TEXT NOT NULL,
  map_json TEXT NOT NULL,
  PRIMARY KEY (repo, sprint_id)
);
