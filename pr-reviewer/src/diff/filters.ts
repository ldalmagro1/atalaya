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

/** Markdown: la documentación del PR no debe influir en la revisión. */
export const isMarkdown = (file: Pick<FilterableFile, 'filename'>): boolean =>
  MARKDOWN.test(file.filename);

const RULES: Rule[] = [
  hasNoPatch,
  isRemoved,
  isLockfile,
  isMinified,
  isSourceMap,
  isInGeneratedDir,
  isImageOrFont,
  isMarkdown,
];

/** `true` si el archivo queda desmarcado por defecto. Salvo el Markdown, se puede marcar igual. */
export const isIgnored: Rule = (file) => RULES.some((rule) => rule(file));
