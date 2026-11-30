import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    coverage: {
      provider: 'v8',
      // Incluye también los archivos que ningún test importa.
      include: ['src/**/*.{ts,tsx}'],
      exclude: ['**/*.test.{ts,tsx}', '**/*.d.ts'],
      reporter: ['text', 'json-summary'],
      // Cobertura medida en ATAL-37, hacia abajo a múltiplo de 5 (ver DECISIONES.md).
      thresholds: { lines: 100, branches: 100 },
    },
  },
});
