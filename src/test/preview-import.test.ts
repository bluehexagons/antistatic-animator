import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { loadGameModules } from '../../scripts/preview-game-modules.mjs';

it.each([
  ['app/src', 'ts'],
  ['app/dist/src', 'js'],
])('resolves game modules and their stubbed dependencies in %s', async (layout, extension) => {
  const temp = await mkdtemp(join(tmpdir(), 'animator-preview-'));
  try {
    const directory = join(temp, layout, 'game');
    await mkdir(directory, { recursive: true });
    await Promise.all([
      writeFile(
        join(directory, `item-entities.${extension}`),
        `
        import { value } from './pose.js';
        import { transform } from '../gfx/renderer.js';
        export const sample = transform(value);
      `
      ),
      writeFile(join(directory, `pose.${extension}`), 'export const value = 21;'),
    ]);
    const result = await loadGameModules(temp, {
      modules: ['game/item-entities', 'game/pose'],
      entry: "export { sample } from 'game/item-entities';",
      known: '{ transform: (value) => value * 2 }',
    });
    expect(result.sample).toBe(42);
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
});
