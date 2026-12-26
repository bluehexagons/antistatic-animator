import { stageValidatorPlugin } from './scripts/stage-validator-plugin.mjs';
import { defineConfig } from 'rolldown';

// The Electron main and preload bundles. Vite builds the renderer.
const shared = {
  platform: 'node',
  external: ['electron', 'electron-devtools-installer', 'jsonc-parser', 'rolldown'],
  // The Node release inside the pinned Electron.
  transform: { target: 'node24' },
};

export default defineConfig([
  {
    ...shared,
    plugins: [stageValidatorPlugin],
    input: 'src/electron.ts',
    output: { file: 'dist/electron.js', format: 'esm' },
  },
  {
    ...shared,
    input: 'src/preload.ts',
    // A sandboxed preload script has to be CommonJS.
    output: { file: 'dist/preload.cjs', format: 'cjs' },
  },
  {
    ...shared,
    input: 'src/runtime/preview-worker.ts',
    external: ['rolldown', 'jsonc-parser'],
    output: { file: 'dist/preview-worker.js', format: 'esm' },
  },
]);
