/**
 * Qué commits de la rama base trajo cada PR fusionado, según el grafo de padres. Función pura.
 *
 * Con commit de fusión, son los que se alcanzan desde la rama del PR y no desde la base de antes
 * de fusionar. Con squash es el único que dejó; con rebase solo se reconoce el último, porque los
 * demás no quedan enlazados al PR.
 */
export interface GraphCommit {
  sha: string;
  parents: readonly string[];
}

export interface MergedPull {
  number: number;
  mergeCommitSha: string | null;
}

/** Sha → números de los PRs que lo trajeron. Los que no entraron por ningún PR no figuran. */
export function attributeCommits(
  commits: readonly GraphCommit[],
  pulls: readonly MergedPull[],
): Map<string, number[]> {
  const parents = new Map(commits.map((commit) => [commit.sha, commit.parents]));
  const attributed = new Map<string, number[]>();

  /** Lo que se alcanza desde `from` dentro de los commits leídos, sin entrar en `excluded`. */
  function reach(from: readonly string[], excluded: ReadonlySet<string>): Set<string> {
    const seen = new Set<string>();
    const pending = [...from];
    while (pending.length > 0) {
      const sha = pending.pop()!;
      if (seen.has(sha) || excluded.has(sha) || !parents.has(sha)) continue;
      seen.add(sha);
      pending.push(...parents.get(sha)!);
    }
    return seen;
  }

  for (const { number, mergeCommitSha } of pulls) {
    if (mergeCommitSha === null || !parents.has(mergeCommitSha)) continue;
    const [first, ...others] = parents.get(mergeCommitSha)!;
    const brought =
      first !== undefined && others.length > 0
        ? reach(others, reach([first], new Set()))
        : new Set<string>();
    brought.add(mergeCommitSha);
    for (const sha of brought) {
      const list = attributed.get(sha);
      if (list) list.push(number);
      else attributed.set(sha, [number]);
    }
  }
  return attributed;
}
