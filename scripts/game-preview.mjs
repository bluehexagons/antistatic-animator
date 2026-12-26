// Step the game's own animation code through every character's animations and
// compare each frame with what the animator draws.
import { readdirSync, readFileSync } from 'node:fs';
import { basename, dirname, resolve } from 'node:path';
import * as JSONC from 'jsonc-parser';
import { build } from 'rolldown';

/** Game modules that run for real. Everything they import is replaced. */
const MODULES = [
  'animation',
  'bubbles',
  'character-ik',
  'ground-support',
  'hurtbubble-model-transforms',
];

/** What the replaced modules have to provide while a pose is computed. */
const STUBS = `
const anything = new Proxy(function () {}, {
  get: (_, key) => (key === 'prototype' ? {} : key === Symbol.toPrimitive ? () => 0 : anything),
  apply: () => 0,
  construct: () => ({}),
});
const known = {
  Color: class { rgba = [0, 0, 0, 1]; hsla = [0, 0, 0, 1]; },
  Status: class {},
  computeAngle: () => 0,
  constants: {},
  defaultHandlers: {},
  energyCost: () => 0,
  footstepKeyframe: () => false,
  getTicks: () => 0,
  map: (values) => new Map(Object.entries(values)),
  objHas: (value, key) => Object.prototype.hasOwnProperty.call(value, key),
};
`;

/** The game's animation classes, without the engine around them. */
const loadGame = async (game) => {
  const source = (name) => resolve(game, `app/src/game/${name}.ts`);
  const imported = new Map();
  for (const name of MODULES) {
    const text = readFileSync(source(name), 'utf8');
    for (const [, list, from] of text.matchAll(/import (?:type )?\{([^}]*)\} from '([^']+)'/g)) {
      const names = imported.get(basename(from, '.js')) ?? new Set();
      imported.set(basename(from, '.js'), names);
      for (const entry of list.split(',')) {
        const [exported] = entry
          .trim()
          .replace(/^type /, '')
          .split(' as ');
        if (exported) names.add(exported);
      }
    }
  }
  const { output } = await build({
    input: '\0game',
    logLevel: 'silent',
    platform: 'node',
    write: false,
    plugins: [
      {
        name: 'game',
        resolveId(id, from) {
          if (id === '\0game' || from === '\0game') return id;
          if (id === 'gl-matrix' || id.startsWith('@bluehexagons/easing')) {
            return new URL(import.meta.resolve(id)).pathname;
          }
          if (!MODULES.some((name) => from === source(name))) return null;
          const name = basename(id, '.js');
          return MODULES.includes(name) ? resolve(dirname(from), `${name}.ts`) : `\0stub:${name}`;
        },
        load(id) {
          if (id === '\0game') {
            return `export { Animation } from '${source('animation')}';
              export * from '${source('character-ik')}';
              export * from '${source('bubbles')}';`;
          }
          if (!id.startsWith('\0stub:')) return null;
          const names = [...(imported.get(id.slice('\0stub:'.length)) ?? [])];
          return `${STUBS}${names
            .map(
              (name) =>
                `const _${name} = known.${name} ?? anything; export { _${name} as ${name} };`
            )
            .join('\n')}`;
        },
      },
    ],
  });
  return import(`data:text/javascript,${encodeURIComponent(output[0].code)}`);
};

/** As much of a fighter as the game needs to pose one, in the air so that no floor moves it. */
const createFighter = (character) => {
  const point = () => [0, 0];
  const fighter = {
    x: 0,
    y: 0,
    dx: 0,
    dy: 0,
    face: 1,
    posedFace: 1,
    lag: 0,
    slide: 0,
    height: 10,
    hbTime: 0,
    airborne: true,
    hover: null,
    platform: null,
    animationSpeed: 1,
    skeletonScale: character.skeletonScale || 1,
    bubbleScale: character.bubbleScale || 1,
    animations: {},
    chargedAnimationSet: new Set(),
    collided: [],
    controller: { hmove: 0, vmove: 0 },
    data: new Map(),
    lastHb: [],
    scheduledAnimation: ['', false],
    shield: { energy: 1 },
    namedbubbles: new Map(
      character.hurtbubbles.flatMap(({ name }, i) => [
        [name, i + 1],
        [`${name}2`, -i - 1],
      ])
    ),
    hurtbubbleCount: character.hurtbubbles.length,
    hurtbubbles: character.hurtbubbles.map(({ i1, i2, ik }) => ({
      ik: ik ?? -1,
      i1,
      i2,
      from: point(),
      to: point(),
      lastFrom: point(),
      lastTo: point(),
      modelTranslation: point(),
      defaultModelTranslation: point(),
      state: 0,
    })),
    playAudio() {},
    schedule() {},
    setAnimation: () => true,
    spawn() {},
  };
  // A pivot can turn the fighter after its pose is set, so note which way that pose faced.
  let radius = 0;
  if (fighter.hurtbubbles.length)
    Object.defineProperty(fighter.hurtbubbles[0], 'radius', {
      get: () => radius,
      set(value) {
        radius = value;
        fighter.posedFace = fighter.face;
      },
    });
  return fighter;
};

/** Every difference between the game and the animator, and how many frames were compared. */
export const comparePreview = async (game, animator, registered) => {
  const core = await loadGame(game);
  const { interpolatedPose, previousPose } = animator.interpolate;
  const { hitbubblesForKeyframe, resolveHitbubble } = animator.stageUtils;
  const directory = resolve(game, 'app/characters/data');
  const read = (file) => JSONC.parse(readFileSync(resolve(directory, file), 'utf8'));
  const differences = [];
  let frames = 0;
  let hits = 0;
  let grounded = 0;

  for (const file of readdirSync(directory).filter((name) => name.endsWith('_anim.json'))) {
    const character = read(file.replace('_anim', ''));
    const authored = read(file);
    const loaded = read(file);
    core.Animation.prepareAnimationData(
      loaded,
      character.hurtbubbles,
      Object.fromEntries([...registered(character)].map((name) => [name, () => true]))
    );
    const radii = animator.characterInfo.radiusScales(character);

    for (const [name, source] of Object.entries(authored)) {
      if (character.itemGrip)
        for (const face of [1, -1]) {
          const fighter = createFighter(character);
          const slope = face === 1 ? 0 : 16;
          const edge = face === 1 ? 100 : 3;
          const rise = Math.tan((slope * Math.PI) / 180);
          const limit = edge * fighter.skeletonScale;
          fighter.face = face;
          fighter.airborne = false;
          fighter.platform = {
            velocityAt: () => 0,
            x: -250,
            y: 250 * rise,
            x2: limit,
            y2: -limit * rise,
            top: true,
            collisionEnabled: true,
          };
          const motion = animator.groundFrames(
            { body: character, animation: source, slope, face, edge },
            core
          );
          const move = new core.Animation(fighter, loaded[name]);
          move.endAnimation = () => {};
          fighter.activeAnimation = move;
          fighter.lastHurtbubbles = loaded[name].keyframes[0].hurtbubbles;
          fighter.lastHurtbubbleModelTransforms = null;
          for (const frame of motion) {
            core.clearHitbubbles();
            move.step();
            if (fighter.airborne || fighter.posedFace !== face) break;
            grounded++;
            const check = (part, expected, actual) => {
              if (expected.some((v, i) => Math.abs(v - actual[i]) > 1e-3))
                differences.push(
                  character.name + ' ' + name + ' ground ' + part + ' ' + expected + ' vs ' + actual
                );
            };
            const scale = fighter.skeletonScale;
            const point = ([x, y]) => [x * scale, -y * scale];
            fighter.hurtbubbles.forEach(({ from, to }, i) => {
              const bone = frame.bones[i];
              check('bone ' + i, [...point(bone), ...point(bone.slice(2))], [...from, ...to]);
            });
            check('count', [frame.hits.length], [core.getHitbubbleCount()]);
            frame.hits
              .slice(0, core.getHitbubbleCount())
              .forEach((hit, i) =>
                check('hit ' + i, point(hit), [core.hitbubbles[i].x, core.hitbubbles[i].y])
              );
          }
        }
      const fighter = createFighter(character);
      const scale = fighter.skeletonScale;
      const animation = new core.Animation(fighter, loaded[name]);
      let ended = false;
      animation.endAnimation = () => (ended = true);
      fighter.activeAnimation = animation;
      fighter.lastHurtbubbles = loaded[name].keyframes[0].hurtbubbles;
      fighter.lastHurtbubbleModelTransforms = null;

      while (!ended) {
        const { keyframe, midframe: tick } = animation;
        core.clearHitbubbles();
        animation.step();
        frames++;
        const face = fighter.posedFace;
        const compare = (what, ours, theirs) => {
          if (ours.every((value, i) => Math.abs(value - theirs[i]) < 1e-3)) return;
          const show = (values) => values.map((value) => Number(value.toFixed(3))).join(', ');
          differences.push(
            `${character.name} ${name}, keyframe ${keyframe} frame ${tick}, ${what}: animator ${show(ours)}, game ${show(theirs)}`
          );
        };
        const place = ({ x, y }) => [face * x * scale, -y * scale];

        const pose = interpolatedPose(source, keyframe, tick);
        const at = (index) => ({ x: pose[index * 4], y: pose[index * 4 + 1] });
        character.hurtbubbles.forEach((bone, i) => {
          const { from, to, radius } = fighter.hurtbubbles[i];
          compare(bone.name, [...place(at(bone.i1)), ...place(at(bone.i2))], [...from, ...to]);
          compare(`${bone.name} radius`, [pose[bone.i1 * 4 + 2] * radii.hurt * scale], [radius]);
        });

        const duration = source.keyframes[keyframe].duration;
        const active = hitbubblesForKeyframe(source, keyframe).filter(
          ({ start, end }) => tick >= (start ?? 0) && tick < (end || duration)
        );
        const count = core.getHitbubbleCount();
        compare('hitbubble count', [active.length], [count]);
        const prior = previousPose(source, keyframe, tick);
        for (let i = 0; i < Math.min(count, active.length); i++) {
          hits++;
          const hit = resolveHitbubble(active[i], character, pose, prior, keyframe, tick);
          const { x, y, x2, y2, radius } = core.hitbubbles[i];
          compare(`hitbubble ${i}`, place(hit), [x, y]);
          compare(`hitbubble ${i} trail`, place(hit.trail ?? hit), [x2, y2]);
          compare(`hitbubble ${i} radius`, [(active[i].radius ?? 0) * radii.hit * scale], [radius]);
        }
      }
    }
  }
  return { differences, frames, hits, grounded };
};
