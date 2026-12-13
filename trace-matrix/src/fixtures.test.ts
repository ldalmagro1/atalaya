import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { FIXTURE_PATH } from './testing/fake-github.js';

/** El repositorio es público: los fixtures no pueden tener datos reales de GitHub ni de Jira. */
const FIXTURES = resolve(FIXTURE_PATH, '..');
const files = readdirSync(FIXTURES).filter((name) => name.endsWith('.json'));

describe.each(files)('fixture %s', (name) => {
  const raw = readFileSync(resolve(FIXTURES, name), 'utf8');
  // Los blobs van en base64: sin decodificarlos, las comprobaciones no ven su contenido.
  const { blobs = {} } = JSON.parse(raw) as { blobs?: Record<string, { content: string }> };
  const decoded = Object.values(blobs).map((blob) =>
    Buffer.from(blob.content, 'base64').toString('utf8'),
  );
  const text = [raw, ...decoded].join('\n');

  it('solo nombra el repositorio inventado acme/api', () => {
    const urls = text.match(/https?:\/\/[^\s"']+/g) ?? [];
    for (const url of urls) expect(url).toMatch(/^https:\/\/github\.com\/acme\/api(\/|$)/);
  });

  it('solo tiene correos de dominios de ejemplo', () => {
    const emails = text.match(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g) ?? [];
    for (const email of emails) expect(email).toMatch(/@example\.(com|org)$/);
  });

  it('no tiene sitios de Jira ni claves del proyecto real', () => {
    expect(text.toLowerCase()).not.toMatch(/atlassian\.net|atal-\d/);
  });

  it('solo usa claves del proyecto inventado DEMO', () => {
    const keys = text.match(/\b[A-Z][A-Z0-9]+-\d+\b/g) ?? [];
    for (const key of keys) expect(key).toMatch(/^(DEMO|DMO|HTTP)-\d+$/);
  });
});
