import { copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openDatabase, runCoreMigrations, runMigrations, type Db } from '@atalaya/core';
import { REPO_CONTEXT_TEMPLATE, RepoConfig } from '@atalaya/contracts';

const MIGRATIONS = resolve(import.meta.dirname, '..', 'db', 'migrations');

describe('migración 003: el contexto pasa al repositorio', () => {
  let db: Db;
  let previous: string;

  const migrate = (dir: string) =>
    runMigrations({ db, service: 'gateway', prefix: 'gateway_', dir });

  beforeEach(() => {
    db = openDatabase({ path: ':memory:' });
    runCoreMigrations(db);
    previous = mkdtempSync(join(tmpdir(), 'atalaya-migraciones-'));
    for (const file of ['001_repos.sql', '002_access_alerts.sql']) {
      copyFileSync(join(MIGRATIONS, file), join(previous, file));
    }
    migrate(previous);
  });
  afterEach(() => {
    db.close();
    rmSync(previous, { recursive: true, force: true });
  });

  /** Guarda un repo con el formato anterior, aplica lo pendiente y devuelve lo que quedó. */
  const migrated = (stored: string): string => {
    db.prepare("INSERT INTO gateway_repos (owner, name, config_json) VALUES ('o', 'n', ?)").run(
      stored,
    );
    migrate(MIGRATIONS);
    return db.prepare<[], { config_json: string }>('SELECT config_json FROM gateway_repos').get()!
      .config_json;
  };

  const old = (tools: object) =>
    JSON.stringify({ version: 1, github: { defaultBranch: null }, jira: null, tools });

  it('mueve el texto guardado en el revisor y conserva la sección', () => {
    const contextMd = "# Propio\ncon 'comillas' y eñes";
    const config = RepoConfig.parse(
      JSON.parse(migrated(old({ pr_reviewer: { enabled: true, settings: { contextMd } } }))),
    );
    expect(config.context).toBe(contextMd);
    expect(config.tools).toEqual({ pr_reviewer: { enabled: true, settings: {} } });
  });

  it('sin texto guardado deja la plantilla, la misma de los repositorios nuevos', () => {
    const config = RepoConfig.parse(JSON.parse(migrated(old({}))));
    expect(config.context).toBe(REPO_CONTEXT_TEMPLATE);
    expect(config.tools).toEqual({});
  });

  it('no toca una fila que no es JSON', () => {
    expect(migrated('esto no es JSON')).toBe('esto no es JSON');
  });
});
