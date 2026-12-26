// Exercise real editor writes and the native Training worker in a disposable source tree.
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createServer } from 'vite';
const game = resolve(process.argv[2] ?? '../antistatic');
const dir = mkdtempSync(join(tmpdir(), 'animator-live-'));
const vite = await createServer({
  root: resolve(import.meta.dirname, '..'),
  appType: 'custom',
  logLevel: 'silent',
  optimizeDeps: { noDiscovery: true },
  server: { middlewareMode: true, hmr: false, watch: null },
});
try {
  for (const path of [
    'app/dist',
    'app/characters',
    'app/assets',
    'app/icons',
    'app/src',
    'app/tests/harness',
    'build/Release',
    'scripts',
    'package.json',
  ])
    cpSync(join(game, path), join(dir, path), { recursive: true, dereference: true });
  symlinkSync(join(game, 'node_modules'), join(dir, 'node_modules'), 'junction');
  const { AntistaticProcessManager } = await vite.ssrLoadModule('/src/runtime/antistatic.ts');
  const { author } = await vite.ssrLoadModule('/src/author.ts');
  const runtime = new AntistaticProcessManager();
  const request = async (command, fields = {}) => {
    const response = await runtime.requestAgentPlay({ command, ...fields });
    assert.ok(response.ok, response.error?.message);
    return response.result;
  };
  const until = async (test) => {
    const start = Date.now();
    for (;;) {
      await request('step');
      const result = await request('animator');
      if (test(result)) return result;
      assert.ok(Date.now() - start < 5000, 'Reload timed out ' + JSON.stringify(result.reports));
    }
  };
  try {
    await runtime.startAgentPlay({
      rootDir: dir,
      startMode: 'training',
      compile: false,
      render: false,
      softwareGl: false,
      resolution: '960x540',
    });
    for (const [port, character] of ['Silicon', 'Carbon'].entries())
      await request('add-controller', { port, character });
    await request('wait', {
      until: { scene: 'training', playerCount: 2, sceneInputReady: true },
      maxFrames: 90,
    });
    await request('animator', { setup: { entity: 'Silicon', move: 'idle', watch: true } });
    await request('training-menu-action', { action: { kind: 'save-state' } });
    const path = join(dir, 'app/characters/data/silicon.json');
    const original = readFileSync(path, 'utf8');
    const before = (await request('animator')).entities[0].width;
    const change = [
      'patch',
      'Silicon',
      'body',
      JSON.stringify([{ op: 'replace', path: '/width', value: before + 1 }]),
      '--game',
      dir,
    ];
    const plan = await author(change, dir);
    assert.ok(plan.ok);
    assert.ok((await author([...change, '--write', '--expect', plan.revision], dir)).written);
    const applied = await until((s) => s.entities[0].width === before + 1);
    assert.equal(applied.reports.at(-1).slotCleared, true);
    assert.equal(applied.reports.at(-1).status, 'applied');
    writeFileSync(path, '{');
    const rejected = await until((s) => s.reports.at(-1)?.status === 'rejected');
    assert.equal(rejected.entities[0].width, before + 1);
    assert.ok(rejected.reports.at(-1).reason);
    writeFileSync(path, original);
    const fixed = await until((s) => s.entities[0].width === before);
    assert.equal(fixed.reports.at(-1).status, 'applied');
    console.log(
      'PASS guarded edit → Training → invalidation → malformed file retained last good → recovery'
    );
  } finally {
    await runtime.dispose();
  }
} finally {
  await vite.close();
  rmSync(dir, { recursive: true, force: true });
}
