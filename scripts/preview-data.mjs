// Read preview data from the game copy explicitly selected by the user.
import { readFile, readdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { parse } from 'jsonc-parser';
import { loadGameModules } from './preview-game-modules.mjs';

const bodyFields = [
  'name',
  'width',
  'height',
  'walkSpeed',
  'headbubble',
  'corebubble',
  'color',
  'hurtbubbles',
  'skeletonScale',
  'bubbleScale',
];

const gameModules = (game) =>
  loadGameModules(game, {
    modules: [
      'game/bubbles',
      'game/entity-types',
      'game/ground-support',
      'game/item-definitions',
      'game/item-entities',
      'game/item-rules',
      'game/item-animations',
      'game/npc-definitions',
      'game/npc-entities',
      'game/npc-kit',
      'gfx/character-motion',
      'gfx/character-presentation-data',
      'gfx/item-rendering',
      'gfx/model-socket',
      'gfx/npc-rendering',
      'gfx/printer-rendering',
      'math/math',
      'utils/character-files',
      'utils/character-json',
    ],
    entry: `
      import 'game/item-entities';
      import 'game/npc-entities';
      export { itemDefinitions } from 'game/item-definitions';
      export { npcDefinitions } from 'game/npc-definitions';
      export { npcLooks, renderNpc } from 'gfx/npc-rendering';
      export { renderItem } from 'gfx/item-rendering';
      export { addFighterItemAnimations } from 'game/item-animations';
      export const registered = globalThis.previewEntityBuilders;
      export const drawn = globalThis.previewDrawnParts ??= [];`,
    known: `{
      getCharacterFiles: (_name, ...files) => files.map(file => globalThis.previewCharacterFiles.get(file)),
      registerEntity: (name, build, handlers) =>
        (globalThis.previewEntityBuilders ??= new Map()).set(name, { build, handlers }),
      Prefab: {
        build: ({ models }) => ({
          models: models.map(({ name }) => ({
            name,
            slices: [],
            materialForSourceSlot: () => ({ emissiveStrength: 0 }),
            editMaterial: () => {},
            transform: glMatrix.mat4.fromScaling(glMatrix.mat4.create(), [1, -1, -1]),
            rootTransform: glMatrix.mat4.create(),
          })),
        }),
      },
      renderStagePrefab: ({ models }) => (globalThis.previewDrawnParts ??= []).push(...models),
      motionSampleFraction: () => 1,
      readCapsulePreparation: () => undefined,
      growIn: () => 1,
      stuckBearer: () => undefined,
      npcTimeLeft: () => null,
      renderTick: () => globalThis.previewFrame,
      npcData: {},
      itemData: {},
      itemTimeLeft: () => null,
      heldCharges: () => 1,
      bootProgress: () => 0,
      normalizeAccessibilityPreferences: () => ({
        reducedMotion: true,
        hitFlashIntensity: 1,
        screenShakeIntensity: 0,
      }),
      ...Object.fromEntries(
        ['callHelper', 'fireShot', 'lungeDust', 'slamFloor', 'warnFloor'].map((name) => [name, () => {}])
      ),
    }`,
  });

// Omit functions. Nothing in the preview catalog needs executable handlers.
const dataOnly = (value) =>
  JSON.parse(
    JSON.stringify(value, (_, field) => (typeof field === 'function' ? undefined : field))
  );

const capturedMatrix = (model) =>
  model ? Array.from(model.transform, (value) => Number(value.toFixed(5))) : null;

/** Supply the selected game's files to its character loader without starting its watchers. */
export const withPreviewGame = async (game, visit) => {
  const directory = resolve(game, 'app/characters/data');
  const names = (await readdir(directory)).filter((name) => /\.jsonc?$/.test(name));
  const files = new Map(
    await Promise.all(
      names.map(async (name) => {
        const filename = resolve(directory, name);
        return [name, { filename, content: await readFile(filename, 'utf8') }];
      })
    )
  );
  globalThis.previewCharacterFiles = files;
  try {
    return await visit(await gameModules(game), files);
  } finally {
    delete globalThis.previewCharacterFiles;
    delete globalThis.previewEntityBuilders;
    delete globalThis.previewDrawnParts;
    delete globalThis.previewFrame;
  }
};

const fighterItemMoves = (files, engine) => {
  const moves = Object.create(null);
  for (const [file, { content }] of files) {
    if (!/_anim\.jsonc?$/.test(file)) continue;
    const body = files.get(file.replace(/_anim(?=\.jsonc?$)/, ''));
    const character = parse(body.content);
    if (!character.itemGrip) continue;
    const animations = parse(content);
    const original = new Map(Object.entries(animations));
    engine.addFighterItemAnimations({ ...character, animations });
    const additions = Object.fromEntries(
      Object.entries(animations).filter(([name, value]) => value !== original.get(name))
    );
    moves[character.name] = dataOnly(additions);
  }
  return moves;
};

const npcFrames = (engine, character, animations, interpolate) => {
  const { drawn, npcLooks, renderNpc } = engine;
  const parts = npcLooks[character.name].models;
  const frames = Object.fromEntries(
    Object.entries(animations).map(([name, animation]) => {
      const samples = [];
      let frame = 0;
      const playable = animation.keyframes.slice(0, -1);
      const length = playable.reduce((sum, part) => sum + part.duration, 0);
      for (const [keyframe, { duration }] of playable.entries()) {
        for (let tick = 0; tick < duration; tick++, frame++) {
          const pose = interpolate(animation, keyframe, tick);
          if (!pose) throw new Error(`No pose for ${character.name} ${name} at frame ${frame}`);
          const speed = name === 'move' ? (character.walkSpeed ?? 0) : 0;
          const distance = frame * speed;
          const point = (i) => [pose[i * 4], -pose[i * 4 + 1]];
          drawn.length = 0;
          globalThis.previewFrame = frame;
          renderNpc({
            ...character,
            x: distance,
            y: 0,
            dx: speed,
            face: 1,
            lag: 0,
            playerNumber: -1,
            skeletonScale: character.skeletonScale ?? 1,
            bubbleScale: character.bubbleScale ?? 1,
            animation: name,
            activeAnimation: {
              keyframe,
              frame,
              midframe: tick,
              keyframes: animation.keyframes,
              duration: length,
            },
            controller: { hright: 1, vright: 0 },
            data: new Map(),
            lastInjury: {},
            hurtbubbles: character.hurtbubbles.map((bone) => ({
              ...bone,
              from: point(bone.i1),
              to: point(bone.i2),
              radius: pose[bone.i1 * 4 + 2],
              state: pose[bone.i1 * 4 + 3],
              modelTranslation: [0, 0],
              modelRotation: 0,
            })),
          });
          samples.push(
            parts.map((_, index) => {
              const matrix = capturedMatrix(drawn[index]);
              if (matrix) matrix[12] = Number((matrix[12] - distance).toFixed(5));
              return matrix;
            })
          );
        }
      }
      return [name, samples];
    })
  );
  return { parts, frames };
};

export const previewCatalog = (engine, files, interpolate) => {
  const entities = [];
  for (const [name, { build }] of engine.registered) {
    const item = engine.itemDefinitions[name];
    const npc = engine.npcDefinitions[name];
    if (!item && !npc) continue;
    const body = build(true);
    const character = dataOnly(Object.fromEntries(bodyFields.map((field) => [field, body[field]])));
    const animations = dataOnly(body.animations);
    if (item) {
      engine.drawn.length = 0;
      globalThis.previewFrame = 0;
      engine.renderItem({
        name,
        x: 0,
        y: 0,
        face: 1,
        lag: 0,
        animation: 'idle',
        data: new Map(),
      });
      const rest = engine.drawn.map(capturedMatrix);
      entities.push({ kind: 'item', character, animations, model: item.model, rest });
    } else
      entities.push({
        kind: 'npc',
        character,
        animations,
        ...npcFrames(engine, character, animations, interpolate),
      });
  }
  return { version: 1, entities, fighterMoves: fighterItemMoves(files, engine) };
};

export const makePreviewData = (game, interpolate) =>
  withPreviewGame(game, (engine, files) => previewCatalog(engine, files, interpolate));
