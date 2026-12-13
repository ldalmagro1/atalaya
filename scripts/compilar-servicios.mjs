// Empaqueta cada servicio en `<servicio>/dist/index.js` para ejecutarlo con `node`, sin tsx.
// Se incluye el código de `@atalaya/*` (TypeScript); las dependencias de npm quedan afuera.
// La salida está a la misma profundidad que `src/`, así que las rutas relativas a
// `import.meta.dirname` (raíz del repo y migraciones) siguen valiendo.
import { resolve } from 'node:path';
import { build } from 'esbuild';

const RAIZ = resolve(import.meta.dirname, '..');

// Al sumar un servicio nuevo, agregarlo aquí y en `scripts/produccion/servicios.ts`.
const SERVICIOS = ['gateway', 'pr-reviewer', 'sprint-map', 'trace-matrix'];

const soloWorkspaces = {
  name: 'solo-workspaces',
  setup(compilacion) {
    // Todo import por nombre de paquete queda externo, salvo los de este monorepo.
    compilacion.onResolve({ filter: /^[^./]/ }, ({ path, kind }) => {
      if (kind === 'entry-point' || path.startsWith('@atalaya/') || /^[a-z]:/i.test(path)) {
        return undefined;
      }
      return { path, external: true };
    });
  },
};

for (const servicio of SERVICIOS) {
  await build({
    entryPoints: [resolve(RAIZ, servicio, 'src', 'index.ts')],
    outfile: resolve(RAIZ, servicio, 'dist', 'index.js'),
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node24',
    sourcemap: true,
    plugins: [soloWorkspaces],
    logLevel: 'warning',
  });
  console.log(`Compilado ${servicio}/dist/index.js`);
}
