import { describe, expect, it } from 'vitest';
import { createIdMatcher } from './pattern.js';
import { extractFromBranch, extractFromCommit, extractFromPullRequest } from './sources.js';

const matcher = createIdMatcher('^DEMO-\\d+$', 'DEMO');

describe('ramas', () => {
  it.each([
    ['feature/DEMO-12-login', ['DEMO-12']],
    ['demo_7-arreglo', ['DEMO-7']],
    ['demo-7_y_demo_8', ['DEMO-7', 'DEMO-8']],
    ['main', []],
  ])('%s', (name, expected) => {
    const found = extractFromBranch(matcher, name);
    expect(found.refs.map((ref) => ref.issueKey)).toEqual(expected);
    expect(found.refs.every((ref) => ref.location === 'name')).toBe(true);
  });

  it('marca como parecida una rama con la clave mal escrita', () => {
    expect(extractFromBranch(matcher, 'DMO-5-tipeo').similar).toEqual([
      { foundKey: 'DMO-5', suggestedKey: 'DEMO-5', location: 'name' },
    ]);
  });
});

describe('commits', () => {
  it('lee el mensaje completo, con varias keys', () => {
    const found = extractFromCommit(matcher, 'DEMO-1: inicio\n\nCierra DEMO-2 y demo-3');
    expect(found.refs.map((ref) => ref.issueKey)).toEqual(['DEMO-1', 'DEMO-2', 'DEMO-3']);
    expect(found.refs[0]!.location).toBe('message');
  });

  it('en un mensaje el guion bajo es una key parecida, no una referencia', () => {
    const found = extractFromCommit(matcher, 'DEMO_4 sin guion');
    expect(found.refs).toEqual([]);
    expect(found.similar).toEqual([
      { foundKey: 'DEMO_4', suggestedKey: 'DEMO-4', location: 'message' },
    ]);
  });
});

describe('pull requests', () => {
  it('busca en el título, el cuerpo y la rama origen', () => {
    const found = extractFromPullRequest(matcher, {
      title: 'DEMO-12 inicio de sesión',
      body: 'Relacionado con DEMO-13.',
      headRef: 'demo_14-login',
    });
    expect(found.refs).toEqual([
      { issueKey: 'DEMO-12', location: 'title' },
      { issueKey: 'DEMO-13', location: 'body' },
      { issueKey: 'DEMO-14', location: 'head_ref' },
    ]);
  });

  it('acepta un cuerpo vacío', () => {
    expect(extractFromPullRequest(matcher, { title: 'x', body: null, headRef: 'y' })).toEqual({
      refs: [],
      similar: [],
    });
  });
});
