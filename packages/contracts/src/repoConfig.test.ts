import { describe, expect, it } from 'vitest';
import {
  CreateRepoBody,
  MAX_REPO_CONTEXT_CHARS,
  REPO_CONTEXT_TEMPLATE,
  JiraConfig,
  RepoConfig,
  ToolConfig,
  ToolId,
  defaultJiraConfig,
  defaultRepoConfig,
  isToolEnabled,
} from './repoConfig.js';

describe('RepoConfig', () => {
  it('acepta la configuración por defecto, con tools vacío', () => {
    const config = defaultRepoConfig();
    expect(config).toEqual({
      version: 1,
      github: { defaultBranch: null },
      context: REPO_CONTEXT_TEMPLATE,
      jira: null,
      tools: {},
    });
    expect(RepoConfig.safeParse(config).success).toBe(true);
  });

  it('limita el largo del contexto', () => {
    const of = (length: number) => ({ ...defaultRepoConfig(), context: 'a'.repeat(length) });
    expect(RepoConfig.safeParse(of(MAX_REPO_CONTEXT_CHARS)).success).toBe(true);
    expect(RepoConfig.safeParse(of(MAX_REPO_CONTEXT_CHARS + 1)).success).toBe(false);
  });

  it('una herramienta sin sección está habilitada; solo la apaga enabled: false', () => {
    const tools = { apagada: { enabled: false, settings: {} } };
    expect(isToolEnabled({ tools }, 'apagada')).toBe(false);
    expect(isToolEnabled({ tools }, 'sin_seccion')).toBe(true);
  });

  it('acepta una clave nueva en tools sin cambiar el schema', () => {
    const config = {
      ...defaultRepoConfig(),
      tools: { story_linter: { enabled: true, settings: { regla: 1, otra: { x: [1] } } } },
    };
    expect(RepoConfig.safeParse(config).success).toBe(true);
  });

  it.each(['PROJ', 'AT', 'A1B2', 'ATAL'])('acepta projectKey %s', (projectKey) => {
    const config = { ...defaultRepoConfig(), jira: { projectKey } };
    expect(RepoConfig.safeParse(config).success).toBe(true);
  });

  it.each(['', 'A', 'atal', '1ATAL', 'AT-AL', 'AT AL', 'Atal'])(
    'rechaza projectKey "%s"',
    (projectKey) => {
      const config = { ...defaultRepoConfig(), jira: { projectKey } };
      expect(RepoConfig.safeParse(config).success).toBe(false);
    },
  );

  it.each([0, 2, '1', null])('rechaza version %j', (version) => {
    expect(RepoConfig.safeParse({ ...defaultRepoConfig(), version }).success).toBe(false);
  });

  it('rechaza una herramienta con ToolId inválido', () => {
    const config = {
      ...defaultRepoConfig(),
      tools: { 'Mala-Id': { enabled: true, settings: {} } },
    };
    expect(RepoConfig.safeParse(config).success).toBe(false);
  });

  it('rechaza settings que no sea un objeto', () => {
    expect(ToolConfig.safeParse({ enabled: true, settings: 'x' }).success).toBe(false);
    expect(ToolConfig.safeParse({ enabled: true, settings: [1] }).success).toBe(false);
    expect(ToolConfig.safeParse({ enabled: true, settings: null }).success).toBe(false);
    expect(ToolConfig.safeParse({ enabled: 'si', settings: {} }).success).toBe(false);
  });

  it('exige jira (puede ser null) y github', () => {
    expect(RepoConfig.safeParse({ ...defaultRepoConfig(), jira: undefined }).success).toBe(false);
    expect(RepoConfig.safeParse({ ...defaultRepoConfig(), github: undefined }).success).toBe(false);
  });
});

describe('JiraConfig', () => {
  it('completa lo que falta en un config.jira anterior, con la escritura apagada', () => {
    const config = RepoConfig.parse({ ...defaultRepoConfig(), jira: { projectKey: 'DEMO' } });
    expect(config.jira).toEqual({
      projectKey: 'DEMO',
      boardId: null,
      storyPointsField: null,
      blockLinkType: 'Blocks',
      doneStatuses: [],
      idPattern: '^DEMO-\\d+$',
      writeEnabled: false,
    });
    expect(config.jira).toEqual(defaultJiraConfig('DEMO'));
  });

  it('el patrón por defecto reconoce solo claves del proyecto', () => {
    const pattern = new RegExp(defaultJiraConfig('DEMO').idPattern);
    expect(pattern.test('DEMO-45')).toBe(true);
    expect(pattern.test('DEMO-x')).toBe(false);
    expect(pattern.test('OTRO-45')).toBe(false);
  });

  it('acepta los campos nuevos y conserva sus valores', () => {
    const jira = {
      projectKey: 'DEMO',
      boardId: '12',
      storyPointsField: 'customfield_10016',
      blockLinkType: 'Bloquea',
      doneStatuses: ['Done', 'Released'],
      idPattern: '^(DEMO|OPS)-[0-9]+$',
      writeEnabled: true,
    };
    expect(JiraConfig.parse(jira)).toEqual(jira);
  });

  it.each([
    { boardId: '' },
    { boardId: 'abc' },
    { boardId: 12 },
    { storyPointsField: 'campo con espacios' },
    { blockLinkType: '' },
    { doneStatuses: [''] },
    { doneStatuses: 'Done' },
    { idPattern: '(' },
    { idPattern: '' },
    { idPattern: 'a'.repeat(201) },
    { writeEnabled: 'si' },
  ])('rechaza %o', (field) => {
    expect(JiraConfig.safeParse({ projectKey: 'DEMO', ...field }).success).toBe(false);
  });
});

describe('ToolId', () => {
  it.each(['pr_reviewer', 'a', 'forecast2', 'sprint_map'])('acepta %s', (id) => {
    expect(ToolId.safeParse(id).success).toBe(true);
  });
  it.each(['', 'PrReviewer', '1tool', '_tool', 'pr-reviewer', 'pr reviewer', 'tool.x'])(
    'rechaza "%s"',
    (id) => {
      expect(ToolId.safeParse(id).success).toBe(false);
    },
  );
});

describe('CreateRepoBody', () => {
  it('acepta owner y name de GitHub', () => {
    expect(CreateRepoBody.safeParse({ owner: 'ejemplo-org', name: 'atalaya.v2_x-y' }).success).toBe(
      true,
    );
  });
  it.each([
    { owner: '', name: 'a' },
    { owner: '-x', name: 'a' },
    { owner: 'a/b', name: 'a' },
    { owner: 'a'.repeat(40), name: 'a' },
    { owner: 'a', name: '' },
    { owner: 'a', name: '.' },
    { owner: 'a', name: '..' },
    { owner: 'a', name: 'a/b' },
    { owner: 'a', name: 'a'.repeat(101) },
    { owner: 'a' },
  ])('rechaza %j', (body) => {
    expect(CreateRepoBody.safeParse(body).success).toBe(false);
  });
});
