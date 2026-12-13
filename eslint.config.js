import tseslint from 'typescript-eslint';
import prettier from 'eslint-config-prettier';

// Regla de aislamiento (ADR-001): ninguna herramienta importa código de otra
// ni de gateway/. Los servicios se comunican por HTTP con los tipos de @atalaya/contracts.
const isolated = (group) => ({
  group: [group],
  message: 'Los servicios no se importan entre sí (ADR-001). Usá HTTP y @atalaya/contracts.',
});

const restrict = (patterns) => ({ 'no-restricted-imports': ['error', { patterns }] });

const forbid = (...groups) => restrict(groups.map(isolated));

// En la web, solo web/src/tools/registry.ts importa de la carpeta de una herramienta.
const onlyRegistry = (regex) => ({
  regex,
  message: 'Solo web/src/tools/registry.ts puede importar de la carpeta de una herramienta.',
});

// Herramientas con carpeta en web/src/tools/<toolId>/. Al sumar una herramienta nueva, agregar su id
// aquí: no puede importar de la carpeta de otra (ver web/src/tools/README.md).
const webTools = ['pr-reviewer', 'sprint-map'];

// Lo que la web nunca importa: otros servicios. Se excluye `src/` porque web/src/tools/pr-reviewer/
// es código de la web y sí se importa por ruta relativa.
const webBase = [
  '@atalaya/gateway',
  '@atalaya/pr-reviewer',
  '@atalaya/sprint-map',
  '@atalaya/trace-matrix',
  '**/gateway/**',
  '**/pr-reviewer/src/**',
  '**/sprint-map/src/**',
  '**/trace-matrix/src/**',
];

function webToolRules() {
  return webTools.map((tool) => {
    const others = webTools.filter((other) => other !== tool);
    return {
      files: [`web/src/tools/${tool}/**/*.{ts,tsx}`],
      rules: forbid(...webBase, ...others.map((other) => `**/${other}/**`)),
    };
  });
}

export default tseslint.config(
  {
    ignores: [
      '**/dist/**',
      '**/node_modules/**',
      '**/coverage/**',
      'data/**',
      'docs/documentacion-proyecto/**',
    ],
  },
  ...tseslint.configs.recommended,
  prettier,
  {
    files: ['pr-reviewer/**/*.{ts,tsx}'],
    rules: forbid(
      '@atalaya/gateway',
      '@atalaya/web',
      '@atalaya/sprint-map',
      '@atalaya/trace-matrix',
      '**/gateway/**',
      '**/web/**',
      '**/sprint-map/**',
      '**/trace-matrix/**',
    ),
  },
  {
    files: ['sprint-map/**/*.{ts,tsx}'],
    rules: forbid(
      '@atalaya/gateway',
      '@atalaya/web',
      '@atalaya/pr-reviewer',
      '@atalaya/trace-matrix',
      '**/gateway/**',
      '**/web/**',
      '**/pr-reviewer/**',
      '**/trace-matrix/**',
    ),
  },
  {
    files: ['trace-matrix/**/*.{ts,tsx}'],
    rules: forbid(
      '@atalaya/gateway',
      '@atalaya/web',
      '@atalaya/pr-reviewer',
      '@atalaya/sprint-map',
      '**/gateway/**',
      '**/web/**',
      '**/pr-reviewer/**',
      '**/sprint-map/**',
    ),
  },
  {
    files: ['gateway/**/*.{ts,tsx}'],
    rules: forbid(
      '@atalaya/pr-reviewer',
      '@atalaya/sprint-map',
      '@atalaya/trace-matrix',
      '@atalaya/web',
      '**/pr-reviewer/**',
      '**/sprint-map/**',
      '**/trace-matrix/**',
      '**/web/**',
    ),
  },
  {
    files: ['web/**/*.{ts,tsx}'],
    rules: forbid(...webBase),
  },
  {
    // App.tsx, pages/, components/, hooks/, api/, theme/…: todo lo que no es una herramienta.
    files: ['web/src/**/*.{ts,tsx}'],
    ignores: ['web/src/tools/**'],
    rules: restrict([
      ...webBase.map(isolated),
      onlyRegistry('(^|/)tools/(?!(registry|types)(\\.[a-z]+)?$)'),
    ]),
  },
  {
    // Los archivos sueltos de tools/ (menos el registro) tampoco importan de las carpetas.
    files: ['web/src/tools/*.{ts,tsx}'],
    ignores: ['web/src/tools/registry.ts'],
    rules: restrict([
      ...webBase.map(isolated),
      onlyRegistry('^\\./(?!(registry|types)(\\.[a-z]+)?$)'),
    ]),
  },
  ...webToolRules(),
);
