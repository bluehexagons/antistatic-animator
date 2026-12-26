import { describe, expect, it, vi } from 'vitest';
import type { EntityData } from '../animator/types';
import { heldItemModels, parsePreviewCatalog, type PreviewItem } from '../models/entities';
import { parseObj } from '../models/obj';
import { fighterModels } from '../models/placement';
import { ModelSource } from '../models/source';
import { MODEL_MANIFEST, PREVIEW_DATA } from '../storage/types';

const mesh =
  'mtllib finish.mtl\no Sample\nv 0 0 0\nv 1 0 0\nv 1 1 0\nv 0 1 0\nusemtl Coat\nf -4 -3 -2 -1';
const character: EntityData = {
  name: 'Fixture',
  hurtbubbles: [
    { name: 'arm', i1: 0, i2: 1, z: 5, prefab: { models: [{ name: 'Sample', alias: 'center' }] } },
  ],
};

describe('local model preview', () => {
  it('loads named meshes and materials through the provided source only', async () => {
    const read = vi.fn(async (name: string) => {
      if (name === 'models.obj') return mesh;
      if (name === 'finish.mtl') return 'newmtl Coat\nKd 0.2 0.4 0.6\nPr 0.5';
      if (name === MODEL_MANIFEST)
        return JSON.stringify({
          models: [{ file: 'models.obj', objects: [{ name: 'Sample' }] }],
        });
      throw new Error('not found');
    });
    const source = new ModelSource({ list: async () => ['models.obj', 'finish.mtl'], read });
    await Promise.all([source.load('Sample'), source.load('Sample')]);
    expect(source.part('Sample')?.slices).toMatchObject([{ count: 6, material: 'Coat' }]);
    expect(source.surface('finish.mtl', 'Coat')?.color).toEqual([0.2, 0.4, 0.6]);
    expect(read.mock.calls.map(([name]) => name)).toEqual([
      MODEL_MANIFEST,
      'models.obj',
      'finish.mtl',
    ]);
  });

  it('follows authored model offsets and hides phased fighter parts', () => {
    const [part] = parseObj(mesh);
    const pose = [10, 20, 2, 1, 20, 20, 2, 1];
    const lookup = () => part;
    const [placed] = fighterModels(character, pose, [1, 2, 0], lookup, () => undefined);
    expect(Array.from(placed.matrix).slice(12, 15)).toEqual([16, -18, 5]);
    pose[3] = 0;
    expect(fighterModels(character, pose, [], lookup, () => undefined)).toEqual([]);
  });

  it('accepts an absent preview catalog but reports malformed exports', async () => {
    const read = vi.fn(async () => {
      throw new Error('Model asset not found');
    });
    const source = new ModelSource({ list: async () => [], read });
    await expect(source.previewCatalog()).resolves.toBeNull();
    await expect(source.previewCatalog()).resolves.toBeNull();
    expect(read).toHaveBeenCalledExactlyOnceWith(PREVIEW_DATA);

    const broken = new ModelSource({ list: async () => [], read: async () => '{' });
    await expect(broken.previewCatalog()).rejects.toThrow(SyntaxError);
  });

  it('loads an optional game-local catalog and validates captured matrices', async () => {
    const exported = {
      version: 1,
      entities: [
        { kind: 'npc', character, animations: {}, parts: ['Sample'], frames: { idle: [[null]] } },
      ],
      fighterMoves: { Fixture: { toss: { keyframes: [{ duration: 1 }] } } },
    };
    const read = vi.fn(async () => JSON.stringify(exported));
    const source = new ModelSource({ list: async () => [], read });
    const catalog = await source.previewCatalog();
    expect(read).toHaveBeenCalledExactlyOnceWith(PREVIEW_DATA);
    expect(catalog?.entities[0].character.name).toBe('Fixture');
    expect(catalog?.fighterMoves.get('Fixture')).toHaveProperty('toss');
    exported.entities[0].frames.idle = [[]];
    expect(() => parsePreviewCatalog(JSON.stringify(exported))).toThrow('Invalid NPC frames');
  });

  it('holds a local item at the authored hand instead of using its floor position', () => {
    const [part] = parseObj(mesh);
    const item: PreviewItem = {
      kind: 'item',
      character,
      animations: {},
      model: { name: 'Sample', scale: 2, base: 6, grip: [1, 2] },
    };
    const [held] = heldItemModels(
      item,
      { ...character, itemGrip: { point: 1, x: 2 } },
      [0, 0, 1, 1, 10, 20, 1, 1],
      () => part,
      () => undefined
    );
    expect(Array.from(held.matrix).slice(12, 15)).toEqual([10, -16, 5]);
  });
});
