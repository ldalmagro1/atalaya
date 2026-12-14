-- Cruce de requerimientos, código y pruebas (ATAL-64). Sin claves foráneas hacia tablas de otro
-- servicio.

-- Con qué configuración se hizo cada escaneo: si cambió, ya no sirve. NULL en los anteriores.
ALTER TABLE tracematrix_scans ADD COLUMN config_key TEXT;

-- Todos los PRs y commits de la rama base de un escaneo, nombren o no un issue: de los que no
-- nombran ninguno sale el código sin requerimiento.
CREATE TABLE tracematrix_pulls (
  scan_id INTEGER NOT NULL REFERENCES tracematrix_scans(id) ON DELETE CASCADE,
  number INTEGER NOT NULL,
  title TEXT NOT NULL,
  url TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('open', 'merged', 'closed')),
  base_ref TEXT NOT NULL,
  head_ref TEXT NOT NULL,
  head_sha TEXT NOT NULL,
  PRIMARY KEY (scan_id, number)
);

CREATE TABLE tracematrix_commits (
  scan_id INTEGER NOT NULL REFERENCES tracematrix_scans(id) ON DELETE CASCADE,
  sha TEXT NOT NULL,
  title TEXT NOT NULL,
  url TEXT NOT NULL,
  -- Números de los PRs fusionados que lo trajeron.
  pulls_json TEXT NOT NULL,
  PRIMARY KEY (scan_id, sha)
);

-- Una fila por corrida: la cobertura se guarda siempre, para ver la evolución. El detalle (filas y
-- hallazgos) se conserva solo en las últimas de cada repositorio.
CREATE TABLE tracematrix_matrices (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  repo TEXT NOT NULL,
  scope_json TEXT NOT NULL,
  -- La configuración con la que se pidió y si fue con `refresh`: distinguen un pedido de otro.
  request_key TEXT NOT NULL DEFAULT '',
  refresh INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL CHECK (status IN ('running', 'done', 'failed')),
  started_at TEXT NOT NULL,
  finished_at TEXT,
  -- Solo en las terminadas.
  scan_id INTEGER,
  scanned_at TEXT,
  issues_read_at TEXT,
  stale INTEGER,
  coverage_json TEXT,
  warnings_json TEXT,
  -- NULL cuando el detalle se borró.
  findings_json TEXT,
  -- Solo en las fallidas.
  error_code TEXT,
  error_message TEXT
);
CREATE INDEX tracematrix_idx_matrices_repo ON tracematrix_matrices(repo, status, id);
-- Una sola en curso por pedido igual.
CREATE UNIQUE INDEX tracematrix_idx_matrices_running
  ON tracematrix_matrices(repo, scope_json, request_key, refresh) WHERE status = 'running';

CREATE TABLE tracematrix_rows (
  matrix_id INTEGER NOT NULL REFERENCES tracematrix_matrices(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  row_id TEXT NOT NULL,
  status TEXT NOT NULL,
  row_json TEXT NOT NULL,
  PRIMARY KEY (matrix_id, position)
);
