-- Alertas del control de acceso público (ATAL-33). Una sola fila abierta por tipo y detalle.
CREATE TABLE gateway_access_alerts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT '',
  route TEXT NOT NULL,
  occurrences INTEGER NOT NULL DEFAULT 1,
  first_seen_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  dismissed_at TEXT
);

CREATE UNIQUE INDEX gateway_access_alerts_open
  ON gateway_access_alerts (kind, detail)
  WHERE dismissed_at IS NULL;
