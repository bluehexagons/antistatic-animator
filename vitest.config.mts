import { defineConfig } from 'vitest/config';
import path from 'node:path';
import { stageValidatorPlugin } from './vite.config.mts';

export default defineConfig({
  plugins: [stageValidatorPlugin],
  test: {
    maxWorkers: 2,
    reporters: ['dot'],
    globals: true,
    // Tests that need a DOM ask for one with `// @vitest-environment happy-dom`.
    environment: 'node',
    setupFiles: ['./src/test/setup.ts'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json', 'html'],
      exclude: [
        'node_modules/**',
        'dist/**',
        'src/test/**',
        '**/*.config.{ts,js}',
        'src/electron.ts',
        'src/preload.ts',
      ],
    },
  },
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, './src'),
    },
  },
});
