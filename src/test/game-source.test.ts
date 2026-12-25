import { mkdtemp, mkdir, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { discoverGameSources, resolveGameSource } from '../runtime/game-source';

it('finds a sibling checkout and resolves a selected data subfolder to its game root', async () => {
  const temp = await mkdtemp(join(tmpdir(), 'animator-source-'));
  try {
    const checkout = join(temp, 'antistatic');
    const data = join(checkout, 'app', 'characters', 'data');
    const install = join(temp, 'Antistatic Release');
    const animator = join(temp, 'animator');
    await Promise.all([
      mkdir(data, { recursive: true }),
      mkdir(join(checkout, 'app', 'src'), { recursive: true }),
      mkdir(join(install, 'app', 'assets', 'stages'), { recursive: true }),
      mkdir(join(checkout, 'unrelated'), { recursive: true }),
      mkdir(animator),
    ]);
    const source = { root: await realpath(checkout), kind: 'checkout' };
    expect(resolveGameSource(data)).toEqual(source);
    expect(resolveGameSource(join(checkout, 'unrelated'))).toBeNull();
    expect(resolveGameSource(install)).toEqual({
      root: await realpath(install),
      kind: 'installation',
    });
    expect(
      discoverGameSources([animator, checkout]).filter(({ root }) => root === source.root)
    ).toEqual([source]);
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
});
