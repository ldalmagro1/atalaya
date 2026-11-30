import { configDefaults, defineConfig } from 'vitest/config';

// `npm run build` emite los `*.test.js` a `dist/`; no deben correr como tests.
export default defineConfig({
  test: {
    exclude: [...configDefaults.exclude, '**/dist/**'],
    coverage: {
      provider: 'v8',
      // Incluye también los archivos que ningún test importa.
      include: ['src/**/*.{ts,tsx}'],
      exclude: [
        '**/*.test.{ts,tsx}',
        '**/*.d.ts',
        'src/index.ts',
        'src/test-*.ts',
        'src/mcp-test-service.ts',
      ],
      reporter: ['text', 'json-summary'],
      // Cobertura medida en ATAL-37, hacia abajo a múltiplo de 5 (ver DECISIONES.md).
      thresholds: { lines: 95, branches: 80 },
    },
  },
});
