import type { PullFile, RepoProvider, RepoRef } from '@atalaya/core';

export const TRUNCATION_MARK = '[... truncado ...]';

/** Lecturas simultáneas: GitHub limita las ráfagas. */
const CONCURRENT_READS = 5;

export interface FileContent {
  filename: string;
  /** `null` si el archivo fue borrado, no es texto o GitHub no entrega su contenido. */
  content: string | null;
}

type IncludedFile = Pick<PullFile, 'filename' | 'status'>;

export interface LoadFileContentsOptions {
  provider: Pick<RepoProvider, 'getFileContent'>;
  ref: RepoRef;
  headSha: string;
  /** Los archivos incluidos en la revisión. */
  files: IncludedFile[];
  maxChars: number;
}

/** Corta en `maxChars` caracteres, sin partir un par sustituto, y agrega la marca. */
export function truncate(content: string, maxChars: number): string {
  if (content.length <= maxChars) return content;
  const cut = content.slice(0, maxChars).replace(/[\uD800-\uDBFF]$/, '');
  return `${cut}\n${TRUNCATION_MARK}`;
}

/** Contenido completo en `headSha` de cada archivo, en el mismo orden. Es dato no confiable. */
export async function loadFileContents(options: LoadFileContentsOptions): Promise<FileContent[]> {
  const { provider, ref, headSha, files, maxChars } = options;

  const load = async ({ filename, status }: IncludedFile): Promise<FileContent> => {
    if (status === 'removed') return { filename, content: null };
    const content = await provider.getFileContent(ref, filename, headSha);
    // Un byte nulo delata un binario: leído como texto sería ilegible.
    if (content === null || content.includes('\0')) return { filename, content: null };
    return { filename, content: truncate(content, maxChars) };
  };

  const contents: FileContent[] = [];
  for (let start = 0; start < files.length; start += CONCURRENT_READS) {
    contents.push(...(await Promise.all(files.slice(start, start + CONCURRENT_READS).map(load))));
  }
  return contents;
}
