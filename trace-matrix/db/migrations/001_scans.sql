-- Escaneos del repositorio (ATAL-63) y las referencias a issues que encontró cada uno. Corren en
-- segundo plano: `running` → `done` o `failed`. Se conservan los últimos terminados de cada repo y
-- el último fallido. Sin claves foráneas hacia tablas de otro servicio.
CREATE TABLE tracematrix_scans (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  repo TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('running', 'done', 'failed')),
  started_at TEXT NOT NULL,
  finished_at TEXT,
  -- Solo en los terminados.
  base_branch TEXT,
  head_sha TEXT,
  test_files INTEGER,
  warnings_json TEXT,
  -- Solo en los fallidos.
  error_code TEXT,
  error_message TEXT
);
CREATE INDEX tracematrix_idx_scans_repo ON tracematrix_scans(repo, status, id);
-- Un solo escaneo en curso por repositorio.
CREATE UNIQUE INDEX tracematrix_idx_scans_running ON tracematrix_scans(repo)
  WHERE status = 'running';

-- Una fila por referencia a un issue que cumple el patrón de ID.
CREATE TABLE tracematrix_refs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  scan_id INTEGER NOT NULL REFERENCES tracematrix_scans(id) ON DELETE CASCADE,
  issue_key TEXT NOT NULL,
  source_type TEXT NOT NULL,
  source_id TEXT NOT NULL,
  source_url TEXT NOT NULL,
  location TEXT NOT NULL
);
CREATE INDEX tracematrix_idx_refs_scan ON tracematrix_refs(scan_id, issue_key);

-- Keys que no cumplen el patrón pero se parecen a la clave del proyecto (posibles errores de
-- tipeo, para los hallazgos de ATAL-64). `suggested_key` es la que probablemente se quiso escribir.
CREATE TABLE tracematrix_similar_refs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  scan_id INTEGER NOT NULL REFERENCES tracematrix_scans(id) ON DELETE CASCADE,
  found_key TEXT NOT NULL,
  suggested_key TEXT NOT NULL,
  source_type TEXT NOT NULL,
  source_id TEXT NOT NULL,
  source_url TEXT NOT NULL,
  location TEXT NOT NULL
);
CREATE INDEX tracematrix_idx_similar_refs_scan ON tracematrix_similar_refs(scan_id);
