import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  // Las librerías en su propio archivo: ninguno pasa del tamaño que avisa Vite.
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: { groups: [{ name: 'vendor', test: /node_modules.*\.[cm]?js$/ }] },
      },
    },
  },
  // La web nunca habla directo con un servicio: todo `/api` va al gateway.
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    proxy: { '/api': 'http://127.0.0.1:3001' },
  },
  test: {
    css: { include: [/main.css/] },
    environment: 'jsdom',
    setupFiles: ['./src/test-setup.ts'],
    coverage: {
      provider: 'v8',
      // Incluye también los archivos que ningún test importa.
      include: ['src/**/*.{ts,tsx}'],
      exclude: ['**/*.test.{ts,tsx}', '**/*.d.ts', 'src/main.tsx', 'src/test-*.{ts,tsx}'],
      reporter: ['text', 'json-summary'],
      // Cobertura medida en ATAL-37, hacia abajo a múltiplo de 5 (ver DECISIONES.md).
      thresholds: { lines: 90, branches: 85 },
    },
  },
});
