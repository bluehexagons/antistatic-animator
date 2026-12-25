// Explicit local export. This command runs selected modules from the game copy
// supplied on the command line, and leaves the result in that copy.
import { writeFile, rename, rm } from 'node:fs/promises';
import { readFile, readdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createServer } from 'vite';
import { parse } from 'jsonc-parser';
import { loadGameModules } from './preview-game-modules.mjs';

const root = resolve(import.meta.dirname, '..');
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
      registerEntity: (name, build) => (globalThis.previewEntityBuilders ??= new Map()).set(name, build),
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
        ['callHelper', 'fireShot', 'lungeDust', 'slamFloor', 'warnFloor'].map((name) => [name, () => () => {}])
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

const fighterItemMoves = async (game, engine) => {
  const directory = resolve(game, 'app/characters/data');
  const animationFiles = (await readdir(directory)).filter((name) => /_anim\.jsonc?$/.test(name));
  return Object.fromEntries(
    await Promise.all(
      animationFiles.map(async (file) => {
        const [body, authored] = await Promise.all([
          readFile(resolve(directory, file.replace(/_anim(?=\.jsonc?$)/, '')), 'utf8'),
          readFile(resolve(directory, file), 'utf8'),
        ]);
        const character = parse(body);
        const animations = { ...parse(authored) };
        const original = new Map(Object.entries(animations));
        engine.addFighterItemAnimations({ ...character, animations });
        const additions = Object.fromEntries(
          Object.entries(animations).filter(([name, value]) => value !== original.get(name))
        );
        return [character.name, dataOnly(additions)];
      })
    )
  );
};

const npcFrames = (engine, character, animations, interpolate) => {
  const { drawn, npcLooks, renderNpc } = engine;
  const parts = npcLooks[character.name].models;
  const frames = Object.fromEntries(
    Object.entries(animations).map(([name, animation]) => {
      const samples = [];
      let frame = 0;
      const playable = animation.keyframes.slice(0, -1);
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
            activeAnimation: { keyframe, frame, midframe: tick },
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

export const makePreviewData = async (game, interpolate) => {
  const engine = await gameModules(game);
  try {
    const entities = [];
    for (const [name, build] of engine.registered) {
      const item = engine.itemDefinitions[name];
      const npc = engine.npcDefinitions[name];
      if (!item && !npc) continue;
      const body = build(true);
      const character = dataOnly(
        Object.fromEntries(bodyFields.map((field) => [field, body[field]]))
      );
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
    return { version: 1, entities, fighterMoves: await fighterItemMoves(game, engine) };
  } finally {
    delete globalThis.previewEntityBuilders;
    delete globalThis.previewDrawnParts;
    delete globalThis.previewFrame;
  }
};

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
