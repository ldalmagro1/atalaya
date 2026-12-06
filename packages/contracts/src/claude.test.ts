import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  MCP_REGISTER_COMMAND,
  MCP_REMOTE_REGISTER_COMMAND,
  MCP_REMOTE_URL,
  MCP_REPO_PLACEHOLDER,
  mcpRemoteRegisterCommand,
  claudeManifestSchema,
  claudeToolGroupSchema,
} from './claude.js';

const repoFile = (path: string) =>
  readFileSync(fileURLToPath(new URL(`../../../${path}`, import.meta.url)), 'utf8');

describe('MCP_REGISTER_COMMAND', () => {
  it('lleva el marcador de la ruta del repositorio', () => {
    expect(MCP_REGISTER_COMMAND).toContain(`node ${MCP_REPO_PLACEHOLDER}\\gateway\\`);
  });

  it.each([
    ['el README', 'README.md'],
    [
      'la guía de instalación',
      'docs/documentacion-proyecto/documentos-dinamicos/guia-instalacion.md',
    ],
  ])('es el mismo que documenta %s', (_name, path) => {
    expect(repoFile(path)).toContain(MCP_REGISTER_COMMAND);
  });
});

describe('comandos del MCP remoto', () => {
  it('apunta por HTTP al dominio publicado y no lleva credenciales', () => {
    expect(MCP_REMOTE_URL).toBe('https://<su-dominio>/mcp');
    expect(MCP_REMOTE_REGISTER_COMMAND).toContain(`--transport http atalaya ${MCP_REMOTE_URL}`);
    expect(MCP_REMOTE_REGISTER_COMMAND).not.toMatch(/--header|-H |--client-secret|Authorization/);
  });

  it('con el dominio de la instalación reemplaza el marcador', () => {
    expect(mcpRemoteRegisterCommand('atalaya.ejemplo.test')).toBe(
      'claude mcp add --scope user --transport http atalaya https://atalaya.ejemplo.test/mcp',
    );
  });

  it.each([
    ['el README', 'README.md'],
    [
      'la guía de instalación',
      'docs/documentacion-proyecto/documentos-dinamicos/guia-instalacion.md',
    ],
  ])('son los mismos que documenta %s', (_name, path) => {
    expect(repoFile(path)).toContain(MCP_REMOTE_REGISTER_COMMAND);
    expect(repoFile(path)).toContain('**Authenticate**');
  });
});

describe('claudeManifestSchema', () => {
  const group = {
    toolId: 'pr_reviewer',
    tools: [{ name: 'pr_reviewer_get_pr', description: 'Lee un PR.', access: 'read' }],
    prompts: [{ name: 'pr_reviewer_review', description: 'Revisión.' }],
  };

  it('acepta los grupos y descarta el esquema de entrada', () => {
    const parsed = claudeManifestSchema.parse({
      groups: [{ ...group, tools: [{ ...group.tools[0], inputSchema: { type: 'object' } }] }],
    });
    expect(parsed.groups[0]?.tools[0]).toEqual(group.tools[0]);
  });

  it('rechaza un acceso write o un id de herramienta inválido', () => {
    expect(
      claudeToolGroupSchema.safeParse({
        ...group,
        tools: [{ ...group.tools[0], access: 'write' }],
      }).success,
    ).toBe(false);
    expect(claudeToolGroupSchema.safeParse({ ...group, toolId: 'PR-Reviewer' }).success).toBe(
      false,
    );
  });
});
