import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import fs from 'node:fs';
import { stageValidatorPlugin } from './scripts/stage-validator-plugin.mjs';
export { stageValidatorPlugin };
const pkg = JSON.parse(fs.readFileSync('package.json', 'utf-8'));
const frameAncestorsHeaders = { 'Content-Security-Policy': "frame-ancestors 'none';" };
export default defineConfig({
  base: process.env.VITE_BASE || './',
  plugins: [stageValidatorPlugin, react()],
  define: {
    'import.meta.env.VITE_APP_VERSION': JSON.stringify(pkg.version),
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    sourcemap: true,
    // The app loads as one chunk, from disk in Electron.
    chunkSizeWarningLimit: 1000,
    // Ship the bundled packages' license texts with the page and desktop app.
    license: { fileName: 'licenses.md' },
  },
  server: {
    port: 5173,
    headers: frameAncestorsHeaders,
  },
  preview: {
    headers: frameAncestorsHeaders,
  },
});
