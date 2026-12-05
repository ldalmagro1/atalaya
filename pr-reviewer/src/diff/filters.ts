import type { PullFile } from '@atalaya/core';

const LOCKFILES = new Set([
  'package-lock.json',
  'yarn.lock',
  'pnpm-lock.yaml',
  'poetry.lock',
  'Cargo.lock',
  'go.sum',
]);

const GENERATED_DIRS = new Set(['dist', 'build', 'node_modules', 'vendor', '.next', 'coverage']);

const MINIFIED = /\.min\.(js|css)$/i;
const SOURCE_MAP = /\.map$/i;
const MARKDOWN = /\.(md|mdx|markdown)$/i;
const IMAGE_OR_FONT = /\.(png|jpe?g|gif|webp|avif|bmp|ico|tiff?|heic|svg|woff2?|ttf|otf|eot)$/i;

export type FilterableFile = Pick<PullFile, 'filename' | 'status' | 'patch'>;
type ChangedFile = FilterableFile & Pick<PullFile, 'additions' | 'deletions'>;

type Rule = (file: FilterableFile) => boolean;

/** Sin diff: un binario o un cambio demasiado grande. */
const hasNoPatch: Rule = (file) => !file.patch;

/** De un archivo borrado solo interesa el nombre. */
const isRemoved: Rule = (file) => file.status === 'removed';

const isLockfile: Rule = ({ filename }) =>
  LOCKFILES.has(filename.slice(filename.lastIndexOf('/') + 1));

const isMinified: Rule = (file) => MINIFIED.test(file.filename);

const isSourceMap: Rule = (file) => SOURCE_MAP.test(file.filename);

/** Dentro de una carpeta generada o de terceros, a cualquier profundidad. */
const isInGeneratedDir: Rule = (file) =>
  file.filename
    .split('/')
    .slice(0, -1)
    .some((dir) => GENERATED_DIRS.has(dir));

const isImageOrFont: Rule = (file) => IMAGE_OR_FONT.test(file.filename);

/** Markdown: la documentación del PR solo influye en la revisión si se pide. */
export const isMarkdown = (file: Pick<FilterableFile, 'filename'>): boolean =>
  MARKDOWN.test(file.filename);

/** Razones para desmarcar un archivo que no dependen de que falte su diff. */
const OTHER_RULES: Rule[] = [
  isRemoved,
  isLockfile,
  isMinified,
  isSourceMap,
  isInGeneratedDir,
  isImageOrFont,
  isMarkdown,
];

const hasOtherReason: Rule = (file) => OTHER_RULES.some((rule) => rule(file));

/** `true` si el archivo queda desmarcado por defecto. Se puede marcar igual. */
export const isIgnored: Rule = (file) => hasNoPatch(file) || hasOtherReason(file);

/** Renombrado o copiado tal cual: no hay contenido cambiado que mostrar. */
const isPureMove = (file: ChangedFile): boolean =>
  (file.status === 'renamed' || file.status === 'copied') &&
  file.additions === 0 &&
  file.deletions === 0;

/**
 * `true` si el archivo queda desmarcado solo porque GitHub no envió su diff: si no se pide, hay
 * que avisar que quedó sin revisar.
 */
export const isLeftOutForNoDiff = (file: ChangedFile): boolean =>
  hasNoPatch(file) && !hasOtherReason(file) && !isPureMove(file);
