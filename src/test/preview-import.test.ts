import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { makePreviewData } from '../../scripts/preview-data.mjs';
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

it('reloads changed pairs and isolates concurrent imports with identical game code', async () => {
  const temp = await mkdtemp(join(tmpdir(), 'animator-preview-'));
  const makeGame = async (folder: string, width: number) => {
    const root = join(temp, folder);
    const data = join(root, 'app/characters/data');
    const source = join(root, 'app/src');
    await Promise.all(
      ['game', 'gfx'].map((name) => mkdir(join(source, name), { recursive: true }))
    );
    await mkdir(data, { recursive: true });
    const modules = {
      'game/item-definitions': `
        import { getCharacterFiles } from '../utils/utils.js';
        const [file] = getCharacterFiles('Fixture', 'fixture.json');
        export const itemDefinitions = { Fixture: JSON.parse(file.content) };`,
      'game/item-entities': `
        import { itemDefinitions } from './item-definitions.js';
        import { registerEntity } from './entities.js';
        registerEntity('Fixture', () => ({ ...itemDefinitions.Fixture, animations: {} }));`,
      'game/item-animations': `
        export const addFighterItemAnimations = ({ animations }) => { animations.added = animations.pose; };`,
      'game/npc-definitions': 'export const npcDefinitions = {};',
      'game/npc-entities': '',
      'gfx/item-rendering': 'export const renderItem = () => {};',
      'gfx/npc-rendering': 'export const npcLooks = {}; export const renderNpc = () => {};',
    };
    await Promise.all(
      Object.entries(modules).map(([name, code]) => writeFile(join(source, name + '.ts'), code))
    );
    const resize = (width: number) =>
      writeFile(join(data, 'fixture.json'), JSON.stringify({ name: 'Fixture', width }));
    await resize(width);
    await writeFile(join(data, 'draft_anim.json'), '{}');
    await writeFile(join(data, 'fighter.jsonc'), '{"name":"Fighter","itemGrip":{}}');
    await writeFile(join(data, 'fighter_anim.json'), '{"pose":{"value":1}}');
    return { resize, read: () => makePreviewData(root, () => []) };
  };
  try {
    const a = await makeGame('one', 11);
    const b = await makeGame('two', 22);
    const first = await a.read();
    expect(first.entities[0].character.width).toBe(11);
    expect(first.fighterMoves).toEqual({ Fighter: { added: { value: 1 } } });
    await a.resize(33);
    const [next, other] = await Promise.all([a.read(), b.read()]);
    expect(next.entities[0].character.width).toBe(33);
    expect(other.entities[0].character.width).toBe(22);
    await writeFile(join(temp, 'one/app/characters/data/fighter_anim.json'), '{"pose":{}');
    await expect(a.read()).rejects.toThrow(/fighter_anim.json/);
    expect((await b.read()).entities[0].character.width).toBe(22);
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
});
