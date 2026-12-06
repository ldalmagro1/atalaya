// Graba respuestas reales de Jira (solo lecturas) para armar los fixtures de los tests.
// Uso: node --env-file=.env scripts/capture-jira-fixture.ts <PROYECTO> <idTablero> <carpeta-de-salida>
// La carpeta de salida debe estar FUERA del repositorio: lo grabado trae datos reales. Después:
// `node scripts/anonymize-jira-fixture.ts <esa carpeta> packages/core/test/fixtures/jira`.
// Las credenciales (JIRA_BASE_URL, JIRA_EMAIL, JIRA_API_TOKEN) salen del entorno y nunca se
// imprimen ni se guardan. La lógica vive en `packages/core/src/jira/capture.ts`.
import { isAbsolute, relative, resolve } from 'node:path';
import { captureJiraFixtures } from '../packages/core/src/jira/capture.ts';

const REPO_ROOT = resolve(import.meta.dirname, '..');

async function main(): Promise<void> {
  const [projectKey, boardId, salida] = process.argv.slice(2);
  const { JIRA_BASE_URL, JIRA_EMAIL, JIRA_API_TOKEN } = process.env;
  if (!projectKey || !boardId || !salida || !JIRA_BASE_URL || !JIRA_EMAIL || !JIRA_API_TOKEN) {
    throw new Error(
      'Uso: node --env-file=.env scripts/capture-jira-fixture.ts <PROYECTO> <idTablero> <carpeta-fuera-del-repo>',
    );
  }
  const outDir = resolve(salida);
  const dentro = relative(REPO_ROOT, outDir);
  if (dentro === '' || (!dentro.startsWith('..') && !isAbsolute(dentro))) {
    throw new Error('La carpeta de salida debe estar fuera del repositorio.');
  }
  const written = await captureJiraFixtures({
    baseUrl: JIRA_BASE_URL.replace(/\/$/, ''),
    email: JIRA_EMAIL,
    apiToken: JIRA_API_TOKEN,
    projectKey,
    boardId,
    outDir,
  });
  console.log(
    `Grabados ${written.length} archivos en ${outDir}. Anonimícelos antes de copiarlos al repo.`,
  );
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
