// Load the same TypeScript modules and stage validator as the editor. The selected
// game is read as data only. No project plugins, runtime or browser are started.
import { resolve } from 'node:path';
import { createServer } from 'vite';

const root = resolve(import.meta.dirname, '..');
const cwd = process.cwd();
process.chdir(root);
let vite;
try {
  vite = await createServer({
    root,
    appType: 'custom',
    logLevel: 'silent',
    optimizeDeps: { noDiscovery: true },
    server: { middlewareMode: true, hmr: false, watch: null },
  });
  const { author } = await vite.ssrLoadModule('/src/author.ts');
  const output = await author(process.argv.slice(2), cwd);
  console.log(JSON.stringify(output));
  if (!output.ok) process.exitCode = 1;
} catch (error) {
  console.log(JSON.stringify({ ok: false, error: error.message ?? String(error) }));
  process.exitCode = 1;
} finally {
  await vite?.close();
}
