-- Conexión OAuth de Jira de la instalación (ATAL-96): una sola fila. Sin tokens: van cifrados en
-- un archivo junto a la base.
CREATE TABLE gateway_jira_connection (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  status TEXT NOT NULL CHECK (status IN ('connected', 'needs_reconnect', 'needs_site')),
  cloud_id TEXT,
  site_url TEXT,
  site_name TEXT,
  scopes_json TEXT NOT NULL,
  sites_json TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
