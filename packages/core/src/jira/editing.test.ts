import { describe, expect, it, vi } from 'vitest';
import { losesFormat } from './markdown.js';
import { defaultRepoConfig, JiraConfig } from '@atalaya/contracts';
import { createJiraProvider, type JiraFetch } from './client.js';

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const config = {
  ...defaultRepoConfig(),
  jira: JiraConfig.parse({ projectKey: 'DEMO', doneStatuses: ['Publicada'] }),
};

const provider = (fetchFn: JiraFetch) =>
  createJiraProvider({
    baseUrl: 'https://ejemplo.atlassian.net',
    email: 'persona@ejemplo.test',
    apiToken: 'token-de-prueba',
    fetchFn,
  });

const user = (index: number, patch: Record<string, unknown> = {}) => ({
  accountId: `cuenta-${index}`,
  displayName: `Persona ${String(index).padStart(3, '0')}`,
  accountType: 'atlassian',
  active: true,
  ...patch,
});

describe('usuarios asignables', () => {
  it('lee todas las páginas, sin inactivos ni aplicaciones, y ordena por nombre', async () => {
    const first = Array.from({ length: 100 }, (_, index) => user(100 - index));
    const fetchFn = vi
      .fn<JiraFetch>()
      .mockResolvedValueOnce(json(200, first))
      .mockResolvedValueOnce(
        json(200, [user(101, { active: false }), user(102, { accountType: 'app' }), user(103)]),
      );
    const users = await provider(fetchFn).listAssignableUsers(config);
    expect(users).toHaveLength(101);
    expect(users[0]).toEqual({ id: 'cuenta-1', name: 'Persona 001' });
    expect(users.at(-1)).toEqual({ id: 'cuenta-103', name: 'Persona 103' });
    expect(fetchFn.mock.calls[1]![0]).toContain(
      '/rest/api/3/user/assignable/search?project=DEMO&startAt=100&maxResults=100',
    );
  });

  it('rechaza una respuesta con formato inesperado', async () => {
    const fetchFn = vi.fn<JiraFetch>().mockResolvedValue(json(200, { otra: 'cosa' }));
    await expect(provider(fetchFn).listAssignableUsers(config)).rejects.toMatchObject({
      code: 'JIRA_UNAVAILABLE',
    });
  });
});

describe('transiciones', () => {
  it('devuelve los estados de destino sin repetir, con su categoría', async () => {
    const to = (name: string, key: string) => ({ id: '1', to: { name, statusCategory: { key } } });
    const fetchFn = vi.fn<JiraFetch>().mockResolvedValue(
      json(200, {
        transitions: [
          to('En curso', 'indeterminate'),
          to('En curso', 'indeterminate'),
          to('Publicada', 'indeterminate'),
          { id: '9' },
        ],
      }),
    );
    await expect(provider(fetchFn).listTransitions(config, 'DEMO-1')).resolves.toEqual([
      { name: 'En curso', category: 'in_progress' },
      { name: 'Publicada', category: 'done' },
    ]);
  });

  it('no pide las de un issue de otro proyecto', async () => {
    const fetchFn = vi.fn<JiraFetch>();
    await expect(provider(fetchFn).listTransitions(config, 'OTRO-1')).rejects.toThrow();
    expect(fetchFn).not.toHaveBeenCalled();
  });
});

describe('descripciones que no se pueden reescribir', () => {
  const doc = (...content: unknown[]) => ({ type: 'doc', version: 1, content });
  const text = (value: string, ...marks: string[]) => ({
    type: 'text',
    text: value,
    ...(marks.length > 0 ? { marks: marks.map((type) => ({ type })) } : {}),
  });
  const paragraph = (...content: unknown[]) => ({ type: 'paragraph', content });
  const item = (...content: unknown[]) => ({ type: 'listItem', content });
  const bullets = (...content: unknown[]) => ({ type: 'bulletList', content });
  const cell = (type: string, attrs: object, ...content: unknown[]) => ({ type, attrs, content });
  const row = (...content: unknown[]) => ({ type: 'tableRow', content });
  const table = (...content: unknown[]) => ({ type: 'table', attrs: { localId: 'x' }, content });
  const header = (value: string) => cell('tableHeader', {}, paragraph(text(value)));
  const data = (...content: unknown[]) => cell('tableCell', {}, ...content);

  it.each([
    ['casillas', { type: 'taskList', content: [] }],
    ['una mención', paragraph({ type: 'mention', attrs: { text: '@Ana' } })],
    ['un panel', { type: 'panel', content: [paragraph(text('a'))] }],
    ['un color de texto', paragraph(text('a', 'textColor'))],
    [
      'una lista dentro de una celda',
      table(row(header('A')), row(data(bullets(item(paragraph(text('a'))))))),
    ],
    [
      'dos párrafos en una celda',
      table(row(header('A')), row(data(paragraph(text('a')), paragraph(text('b'))))),
    ],
    [
      'un color de celda',
      table(row(header('A')), row(cell('tableCell', { background: '#fff' }, paragraph(text('a'))))),
    ],
    ['una tabla sin encabezado', table(row(data(paragraph(text('a')))))],
    ['un encabezado de fila', table(row(header('A')), row(header('b')))],
    ['dos párrafos en una viñeta', bullets(item(paragraph(text('a')), paragraph(text('b'))))],
    ['un texto que parece una lista', paragraph(text('- no es una lista'))],
  ])('bloquea %s', (_, node) => {
    expect(losesFormat(doc(node))).toBe(true);
  });

  it.each([
    ['texto con símbolos', paragraph(text('nombre_de_campo [x] a*b (c) < d & e | f'))],
    [
      'negrita, cursiva y tachado',
      paragraph(text('a', 'strong', 'em'), text(' b '), text('c', 'strike')),
    ],
    [
      'títulos y enlaces',
      { type: 'heading', attrs: { level: 2, localId: 'y' }, content: [text('Título')] },
    ],
    [
      'un enlace',
      paragraph({
        type: 'text',
        text: 'ver',
        marks: [{ type: 'link', attrs: { href: 'https://ejemplo.test/a' } }],
      }),
    ],
    [
      'listas anidadas',
      bullets(item(paragraph(text('[ ] uno')), bullets(item(paragraph(text('dos')))))),
    ],
    [
      'una lista numerada',
      { type: 'orderedList', attrs: { order: 1 }, content: [item(paragraph(text('a')))] },
    ],
    [
      'código, cita y línea',
      { type: 'blockquote', content: [paragraph(text('a')), paragraph(text('b'))] },
    ],
    ['un bloque de código', { type: 'codeBlock', content: [text('const x = 1;\n- [ ] y')] }],
    ['una tabla simple', table(row(header('A')), row(data(paragraph(text('b')))))],
  ])('deja editar %s', (_, node) => {
    expect(losesFormat(doc(node, { type: 'rule' }, paragraph()))).toBe(false);
  });

  it('sin documento no hay nada que perder', () => {
    expect(losesFormat(null)).toBe(false);
  });
});
