import { statSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import fastifyStatic from '@fastify/static';
import type { FastifyInstance } from 'fastify';

/** Prefijos que nunca devuelven la web: una ruta inexistente responde 404 JSON. */
const RESERVED = new Set(['api', 'internal', 'mcp']);

/** Los archivos de `assets/` llevan un hash en el nombre: no cambian nunca. */
const ASSET_MAX_AGE_MS = 365 * 24 * 60 * 60 * 1000;

function isFile(path: string): boolean {
  try {
    return statSync(path).isFile();
  } catch {
    // No existe, o la ruta no es válida (por ejemplo, con un byte nulo).
    return false;
  }
}

/**
 * Sirve la web compilada en el mismo origen que la API (solo en producción). Todo GET o HEAD que
 * no sea de la API ni un archivo existente devuelve `index.html`, que resuelve React Router.
 */
export async function serveWeb(app: FastifyInstance, webDir: string): Promise<void> {
  const root = resolve(webDir);
  if (!isFile(join(root, 'index.html'))) {
    throw new Error(`No está la web compilada en ${root}. Corre «npm run build».`);
  }
  await app.register(fastifyStatic, { root, serve: false });

  app.get('/*', (request, reply) => {
    const path = (request.params as { '*': string })['*'];
    const segments = path.split('/').filter((segment) => segment !== '');
    if (RESERVED.has(segments[0]?.toLowerCase() ?? '')) return reply.callNotFound();

    const file = resolve(root, ...segments);
    const found = file.startsWith(root + sep) && !segments.includes('..') && isFile(file);
    const relative = found ? segments.join('/') : 'index.html';
    return relative.startsWith('assets/')
      ? reply.sendFile(relative, { maxAge: ASSET_MAX_AGE_MS, immutable: true })
      : reply.sendFile(relative, { maxAge: 0 });
  });
}
