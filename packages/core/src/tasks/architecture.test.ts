import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, resolve, sep } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

const REPO_ROOT = resolve(import.meta.dirname, '..', '..', '..', '..');
const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'build', 'coverage']);
const SOURCE_FILE = /\.(ts|tsx|js|jsx|mjs|cjs|mts|cts)$/;
/** Lo que no es una herramienta. La web de cada herramienta sí cuenta. */
const PLATFORM = new Set(['gateway', 'web', 'packages/*']);

/** Un camino hacia el código de Jira de `core`, escrito de cualquier forma. */
const JIRA_PATH = /['"][^'"]*(?:core\/src\/jira|@atalaya\/core\/[^'"]*jira)[^'"]*['"]/;
/** Nombres entre llaves importados o reexportados de `core`. */
const NAMED = /(?:import|export)\s+(?:type\s+)?\{([^}]*)\}\s*from\s*['"]@atalaya\/core['"]/g;
/** Formas que dan acceso a todo `core`, incluido lo de Jira. */
const WHOLE =
  /(?:(?:import|export)\s+(?:type\s+)?\*(?:\s+as\s+\w+)?\s*from\s*|\bimport\(\s*)['"]@atalaya\/core['"]/;

function usesJira(source: string): boolean {
  if (JIRA_PATH.test(source) || WHOLE.test(source)) return true;
  return [...source.matchAll(NAMED)].some(([, names]) => /jira/i.test(names!));
}

function* walk(dir: string): Generator<string> {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) yield* walk(join(dir, entry.name));
    } else if (SOURCE_FILE.test(entry.name)) {
      yield join(dir, entry.name);
    }
  }
}

/** Carpetas de las herramientas: sus servicios (workspaces de la raíz) y sus pantallas. */
function toolDirs(root: string): string[] {
  const { workspaces } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as {
    workspaces: string[];
  };
  const services = workspaces.filter((workspace) => !PLATFORM.has(workspace));
  return [...services, join('web', 'src', 'tools')].map((dir) => join(root, dir));
}

/** Archivos de herramientas que usan algo de Jira en lugar de `TaskProvider`. */
export function findToolJiraImports(root: string): string[] {
  return toolDirs(root)
    .flatMap((dir) => [...walk(dir)])
    .filter((file) => usesJira(readFileSync(file, 'utf8')))
    .map((file) => relative(root, file).split(sep).join('/'));
}

describe('las herramientas solo conocen TaskProvider', () => {
  const temps: string[] = [];
  afterEach(() => {
    for (const dir of temps.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  it('ninguna herramienta importa código de Jira', () => {
    expect(toolDirs(REPO_ROOT).length).toBeGreaterThan(1);
    expect(findToolJiraImports(REPO_ROOT)).toEqual([]);
  });

  function fakeRepo(source: string): string {
    const root = mkdtempSync(join(tmpdir(), 'atalaya-arch-tasks-'));
    temps.push(root);
    const workspaces = ['gateway', 'web', 'linter', 'packages/*'];
    writeFileSync(join(root, 'package.json'), JSON.stringify({ workspaces }));
    mkdirSync(join(root, 'linter', 'src'), { recursive: true });
    mkdirSync(join(root, 'gateway', 'src'), { recursive: true });
    writeFileSync(join(root, 'linter', 'src', 'uso.ts'), source);
    writeFileSync(
      join(root, 'gateway', 'src', 'app.ts'),
      "import { createJiraProvider } from '@atalaya/core';\n",
    );
    return root;
  }

  it.each([
    "import { createJiraProvider } from '@atalaya/core';",
    "import {\n  AppError,\n  type JiraProvider,\n} from '@atalaya/core';",
    "export type { JiraProject } from '@atalaya/core';",
    "import * as core from '@atalaya/core';",
    "export * from '@atalaya/core';",
    "const core = await import('@atalaya/core');",
    "import { x } from '../../packages/core/src/jira/client.js';",
  ])('detecta %j', (source) => {
    expect(findToolJiraImports(fakeRepo(source))).toEqual(['linter/src/uso.ts']);
  });

  it('permite TaskProvider y no mira el gateway', () => {
    const source =
      "import { createTaskProvider, type TaskProvider } from '@atalaya/core';\n" +
      "import type { TaskIssue } from '@atalaya/contracts';\n";
    expect(findToolJiraImports(fakeRepo(source))).toEqual([]);
  });
});
