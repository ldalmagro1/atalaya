import { describe, expect, it } from 'vitest';
import type { TaskIssue } from '@atalaya/contracts';
import { listIssues, type IssueFilters } from './issue-list.js';
import { sprint, story } from './test-sprint.js';

const issues: TaskIssue[] = [
  {
    ...story('DEMO-1', { status: 'Done', epicKey: 'DEMO-50', blocks: ['DEMO-2', 'DEMO-3'] }),
    summary: 'Configurar el acceso',
  },
  {
    ...story('DEMO-2', { epicKey: 'DEMO-50', who: null, points: null, blockedBy: ['DEMO-1'] }),
    description: 'Falta la revisión de los tokens.',
    sprintIds: [],
  },
  story('DEMO-3', { status: 'In Progress', who: 'Beto Díaz', blockedBy: ['DEMO-4'] }),
  story('DEMO-4', { who: 'Beto Díaz', blocks: ['DEMO-3'] }),
  story('DEMO-50', { type: 'epic' }),
  story('DEMO-51', { type: 'subtask' }),
];

const list = (filters: IssueFilters = {}, page = 1, pageSize = 25) =>
  listIssues({ issues, sprints: [sprint], filters, page, pageSize });

const keys = (filters: IssueFilters) => list(filters).issues.map((issue) => issue.key);

describe('listado de issues', () => {
  it('no incluye épicas ni subtareas', () => {
    expect(keys({})).toEqual(['DEMO-1', 'DEMO-2', 'DEMO-3', 'DEMO-4']);
  });

  it.each<[string, IssueFilters, string[]]>([
    ['estado', { status: 'To Do' }, ['DEMO-2', 'DEMO-4']],
    ['responsable', { assignee: 'Beto Díaz' }, ['DEMO-3', 'DEMO-4']],
    ['épica', { epic: 'DEMO-50' }, ['DEMO-1', 'DEMO-2']],
    ['sprint', { sprint: '7' }, ['DEMO-1', 'DEMO-3', 'DEMO-4']],
    ['sin sprint', { sprint: 'none' }, ['DEMO-2']],
    ['sin estimar', { unestimated: true }, ['DEMO-2']],
    ['sin responsable', { unassigned: true }, ['DEMO-2']],
    ['bloqueadas', { blocked: true }, ['DEMO-3']],
  ])('filtra por %s', (_name, filters, expected) => {
    expect(keys(filters)).toEqual(expected);
  });

  it('combina los filtros', () => {
    expect(keys({ status: 'To Do', assignee: 'Beto Díaz', sprint: '7' })).toEqual(['DEMO-4']);
    expect(keys({ epic: 'DEMO-50', unassigned: true, q: 'tokens' })).toEqual(['DEMO-2']);
    expect(keys({ status: 'Done', blocked: true })).toEqual([]);
  });

  it('busca por clave, título y descripción, sin mayúsculas ni tildes', () => {
    expect(keys({ q: 'demo-3' })).toEqual(['DEMO-3']);
    expect(keys({ q: 'ACCESO' })).toEqual(['DEMO-1']);
    expect(keys({ q: ' revision ' })).toEqual(['DEMO-2']);
  });

  it('entrega las bloqueadas de todo el proyecto aunque no estén en la página', () => {
    expect(list({ q: 'nada' }).blockedKeys).toEqual(['DEMO-3']);
  });

  it('avisa cuando cuenta como pendiente un bloqueo que no conoce', () => {
    const unknown = (status: 'To Do' | 'Done') =>
      listIssues({
        issues: [story('DEMO-1', { status, blockedBy: ['OTRO-1'] })],
        sprints: [],
        filters: {},
        page: 1,
        pageSize: 25,
      }).unknownBlocker;
    expect(unknown('To Do')).toBe(true);
    expect(unknown('Done')).toBe(false);
    expect(list().unknownBlocker).toBe(false);
  });

  it('pagina y, si la página ya no existe, entrega la última', () => {
    expect(list({}, 2, 3)).toMatchObject({ total: 4, page: 2, issues: [{ key: 'DEMO-4' }] });
    expect(list({}, 9, 3)).toMatchObject({ page: 2 });
    expect(list({ q: 'nada' }, 3, 3)).toMatchObject({ total: 0, page: 1, issues: [] });
  });

  it('ofrece los valores de todo el proyecto aunque se filtre', () => {
    expect(list({ q: 'nada' }).options).toEqual({
      statuses: ['Done', 'In Progress', 'To Do'],
      assignees: [
        { id: 'Ana Pérez', name: 'Ana Pérez', initials: 'AP' },
        { id: 'Beto Díaz', name: 'Beto Díaz', initials: 'BD' },
      ],
      epics: [{ key: 'DEMO-50', title: 'Historia DEMO-50' }],
      sprints: [sprint],
    });
  });
});
