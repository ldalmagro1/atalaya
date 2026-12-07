import { z } from 'zod';
import { JiraSite } from '@atalaya/contracts';
import type { Db } from '@atalaya/core';

const rowSchema = z.object({
  status: z.enum(['connected', 'needs_reconnect', 'needs_site']),
  cloud_id: z.string().nullable(),
  site_url: z.string().nullable(),
  site_name: z.string().nullable(),
  scopes_json: z.string(),
  sites_json: z.string(),
  expires_at: z.string(),
});

const sitesSchema = z.array(JiraSite.extend({ scopes: z.array(z.string()) }));
const scopesSchema = z.array(z.string());

export interface StoredConnection {
  status: 'connected' | 'needs_reconnect' | 'needs_site';
  site: JiraSite | null;
  scopes: string[];
  /** Sitios entre los que elegir (solo con `needs_site`). */
  sites: z.infer<typeof sitesSchema>;
  expiresAt: string;
}

/** La única fila de `gateway_jira_connection`. No guarda tokens. */
export class JiraConnectionStore {
  constructor(private readonly db: Db) {}

  read(): StoredConnection | null {
    const raw = this.db.prepare('SELECT * FROM gateway_jira_connection WHERE id = 1').get();
    if (raw === undefined) return null;
    const row = rowSchema.parse(raw);
    return {
      status: row.status,
      site:
        row.cloud_id && row.site_url
          ? { cloudId: row.cloud_id, url: row.site_url, name: row.site_name ?? row.site_url }
          : null,
      scopes: scopesSchema.parse(JSON.parse(row.scopes_json)),
      sites: sitesSchema.parse(JSON.parse(row.sites_json)),
      expiresAt: row.expires_at,
    };
  }

  save(connection: StoredConnection): void {
    this.db
      .prepare(
        `INSERT OR REPLACE INTO gateway_jira_connection
           (id, status, cloud_id, site_url, site_name, scopes_json, sites_json, expires_at,
            updated_at)
         VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        connection.status,
        connection.site?.cloudId ?? null,
        connection.site?.url ?? null,
        connection.site?.name ?? null,
        JSON.stringify(connection.scopes),
        JSON.stringify(connection.sites),
        connection.expiresAt,
        new Date().toISOString(),
      );
  }

  delete(): void {
    this.db.prepare('DELETE FROM gateway_jira_connection').run();
  }
}
