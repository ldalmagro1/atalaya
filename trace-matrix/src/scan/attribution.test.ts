import { describe, expect, it } from 'vitest';
import { attributeCommits } from './attribution.js';

const commit = (sha: string, ...parents: string[]) => ({ sha, parents });
const pull = (number: number, mergeCommitSha: string | null) => ({ number, mergeCommitSha });

describe('attributeCommits', () => {
  it('con commit de fusión toma los de la rama del PR, no los de la base', () => {
    // main: m0 - m1 - M; rama: m0 - f1 - (fusión de main) - f2
    const commits = [
      commit('M', 'm1', 'f2'),
      commit('f2', 'x'),
      commit('x', 'f1', 'm1'),
      commit('f1', 'm0'),
      commit('m1', 'm0'),
      commit('m0'),
    ];
    expect(attributeCommits(commits, [pull(1, 'M')])).toEqual(
      new Map([
        ['M', [1]],
        ['f2', [1]],
        ['x', [1]],
        ['f1', [1]],
      ]),
    );
  });

  it('con squash o rebase toma solo el commit que dejó', () => {
    const commits = [commit('s2', 's1'), commit('s1', 'm0'), commit('m0')];
    expect(attributeCommits(commits, [pull(1, 's2')])).toEqual(new Map([['s2', [1]]]));
  });

  it('un commit puede venir de dos PRs', () => {
    const commits = [
      commit('M2', 'm0', 'M1'),
      commit('M1', 'b', 'f'),
      commit('f', 'b'),
      commit('b', 'm0'),
      commit('m0'),
    ];
    const attributed = attributeCommits(commits, [pull(1, 'M1'), pull(2, 'M2')]);
    expect(attributed.get('f')).toEqual([1, 2]);
  });

  it('ignora los PRs cuyo commit no está en la rama base', () => {
    const commits = [commit('m0')];
    expect(attributeCommits(commits, [pull(1, 'otro'), pull(2, null)])).toEqual(new Map());
  });
});
