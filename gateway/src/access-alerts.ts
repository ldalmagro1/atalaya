import type { AccessAlert, AccessAlertKind } from '@atalaya/contracts';
import type { Db } from '@atalaya/core';

interface AlertRow {
  id: number;
  kind: AccessAlertKind;
  detail: string;
  route: string;
  occurrences: number;
  first_seen_at: string;
  last_seen_at: string;
}

/** Deja la primera letra y el dominio: alcanza para reconocerlo sin guardar el correo entero. */
export function maskEmail(email: string): string {
  const at = email.lastIndexOf('@');
  const masked = `${email.slice(0, 1)}***${at > 0 ? email.slice(at) : ''}`;
  return masked.slice(0, 120);
}

/** Acceso a `gateway_access_alerts`. Mientras una alerta siga abierta, repetirla solo la cuenta. */
export class AccessAlertStore {
  constructor(private readonly db: Db) {}

  raise(kind: AccessAlertKind, route: string, detail = ''): void {
    const at = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO gateway_access_alerts (kind, detail, route, first_seen_at, last_seen_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT (kind, detail) WHERE dismissed_at IS NULL
         DO UPDATE SET occurrences = occurrences + 1, route = excluded.route,
                       last_seen_at = excluded.last_seen_at`,
      )
      .run(kind, detail, route.slice(0, 200), at, at);
  }

  /** Las que siguen abiertas, la más reciente primero. */
  open(): AccessAlert[] {
    return this.db
      .prepare<[], AlertRow>(
        `SELECT id, kind, detail, route, occurrences, first_seen_at, last_seen_at
         FROM gateway_access_alerts WHERE dismissed_at IS NULL
         ORDER BY last_seen_at DESC, id DESC`,
      )
      .all()
      .map((row) => ({
        id: row.id,
        kind: row.kind,
        detail: row.detail,
        route: row.route,
        occurrences: row.occurrences,
        firstSeenAt: row.first_seen_at,
        lastSeenAt: row.last_seen_at,
      }));
  }

  /** `false` si no existe o ya estaba descartada. */
  dismiss(id: number): boolean {
    const result = this.db
      .prepare(
        'UPDATE gateway_access_alerts SET dismissed_at = ? WHERE id = ? AND dismissed_at IS NULL',
      )
      .run(new Date().toISOString(), id);
    return result.changes > 0;
  }
}
