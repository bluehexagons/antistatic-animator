import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import fs from 'node:fs';
import { stageValidatorPlugin } from './scripts/stage-validator-plugin.mjs';
export { stageValidatorPlugin };
const pkg = JSON.parse(fs.readFileSync('package.json', 'utf-8'));
const frameAncestorsHeaders = { 'Content-Security-Policy': "frame-ancestors 'none';" };
export default defineConfig({
  base: process.env.VITE_BASE || './',
  plugins: [
    stageValidatorPlugin,
    react(),
    {
      name: 'animator-notices',
      // Vite's dependency report omits local files and separate NOTICE texts.
      generateBundle() {
        const easing = import.meta.resolve('@bluehexagons/easing/package.json');
        for (const [fileName, source] of [
          ['LICENSE', 'LICENSE'],
          ['LICENSE.shared.md', 'src/stage/LICENSE.md'],
          ['NOTICE.easing.txt', new URL('NOTICE.txt', easing)],
        ] as const) {
          const text = fs.readFileSync(source, 'utf8');
          if (!text.trim()) throw new Error(`Empty notice: ${source}`);
          this.emitFile({ type: 'asset', fileName, source: text });
        }
      },
    },
  ],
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
