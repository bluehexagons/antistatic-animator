// Explicit local export. This command runs selected modules from the game copy
// supplied on the command line, and leaves the result in that copy.
import { writeFile, rename, rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createServer } from 'vite';
import { makePreviewData } from './preview-data.mjs';

const root = resolve(import.meta.dirname, '..');
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (!process.argv[2]) {
    console.error('Usage: npm run export:preview -- /path/to/your/antistatic');
    process.exit(1);
  }
  const game = resolve(process.argv[2]);
  const output = resolve(game, 'app/assets/models/animator-preview.json');
  const temporary = `${output}.${process.pid}.tmp`;
  const vite = await createServer({
    root,
    appType: 'custom',
    logLevel: 'error',
    optimizeDeps: { noDiscovery: true },
    server: { middlewareMode: true, hmr: false, watch: null },
  });
  try {
    const { interpolatedPose } = await vite.ssrLoadModule(
      '/src/animator/operations/interpolate.ts'
    );
    const exported = await makePreviewData(game, interpolatedPose);
    if (!exported.entities.length)
      throw new Error('No item or NPC data found in the selected game');
    await writeFile(temporary, JSON.stringify(exported), { flag: 'wx' });
    await rename(temporary, output);
    console.log(`Exported ${exported.entities.length} items and NPCs to ${output}`);
  } catch (error) {
    console.error(
      `Unable to export preview: ${String(error.message).split('\n')[0].slice(0, 300)}`
    );
    process.exitCode = 1;
  } finally {
    await rm(temporary, { force: true });
    await vite.close();
  }
}
