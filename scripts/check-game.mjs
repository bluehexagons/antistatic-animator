// Use a local game checkout to check the file format, fighter previews and saves.
// npm run check:game [-- path to antistatic]
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as JSONC from 'jsonc-parser';
import { transformSync } from 'rolldown/utils';
import { createServer } from 'vite';
import { comparePreview } from './game-preview.mjs';
import { previewCatalog, withPreviewGame } from './preview-data.mjs';

const root = resolve(import.meta.dirname, '..');
const game = resolve(process.argv[2] ?? resolve(root, '../antistatic'));
const source = (path) => readFileSync(resolve(game, path), 'utf8');
const load = (code) => import(`data:text/javascript,${encodeURIComponent(code)}`);

/** Text from the start of `opening` through the first line that is only `closing`. */
const block = (text, opening, closing) => {
  const start = text.indexOf(opening);
  const end = text.indexOf(`\n${closing}\n`, start);
  assert.ok(start >= 0 && end > start, `The game no longer declares "${opening}"`);
  return text.slice(start, end + closing.length + 2);
};

const readEnum = async (text, name) => {
  const { code } = transformSync(`${name}.ts`, block(text, `export enum ${name} {`, '}'));
  const values = (await load(code))[name];
  // Numeric enums also map each value back to its name.
  return Object.entries(values).filter(([key]) => Number.isNaN(Number(key)));
};

/** Names of an object's members `depth` spaces in, relying on the game's formatting. */
const members = (text, depth) =>
  [...text.matchAll(new RegExp(`^ {${depth}}(?:'([^']+)'|(\\w+))\\s*[:(,]`, 'gm'))].map(
    (match) => match[1] ?? match[2]
  );

const animation = source('app/src/game/animation.ts');
const bubbles = source('app/src/game/bubbles.ts');
const handlers = block(
  source('app/src/game/animation-handlers.ts'),
  'export const defaultHandlers',
  '};'
);

const vite = await createServer({
  root,
  appType: 'custom',
  logLevel: 'error',
  optimizeDeps: { noDiscovery: true },
  server: { middlewareMode: true, hmr: false, watch: null },
});
const [schema, constants, lint, files, stages, interpolate, characterInfo, stageUtils] =
  await Promise.all(
    [
      'animator/schema',
      'animator/constants',
      'animator/lint',
      'animator/operations/file-operations',
      'stage/document',
      'animator/operations/interpolate',
      'animator/rendering/character-info',
      'app/stage/stage-utils',
    ].map((path) => vite.ssrLoadModule(`/src/${path}.ts`))
  );

const eventSet = block(animation, 'const handlerEvents = new Set([', ']);');
const actions = block(animation, 'const defaultActions', '};');
const sharedActions = members(actions, 2);
const sharedHandlers = new Map(
  members(handlers, 2).map((slot) => [slot, members(block(handlers, `\n  ${slot}: {`, '  },'), 4)])
);
const gameHandlerEvents = [...eventSet.matchAll(/'(\w+)'/g)].map(([, name]) => name);

/** Every TypeScript file under the given directories of the game, joined. */
const sources = ['app/src', 'app/characters']
  .flatMap((directory) =>
    readdirSync(resolve(game, directory), { recursive: true })
      .filter((file) => file.endsWith('.ts'))
      .map((file) => source(`${directory}/${file}`))
  )
  .join('\n');
/** Boolean fields whose value the game never reads, only whether they exist. */
const presenceFlags = (pattern) =>
  [...new Set([...sources.matchAll(pattern)].map(([, name]) => name))]
    .filter((name) => constants.defaultTypes[name] === 'boolean')
    .sort();

const { parseCharacterDocument, parseAnimationDocument } = await vite.ssrLoadModule(
  '/src/animator/parsing.ts'
);
const characters = readdirSync(resolve(game, 'app/characters/data'))
  .filter((file) => file.endsWith('_anim.json'))
  .map((file) => {
    const text = source(`app/characters/data/${file}`);
    const character = source(`app/characters/data/${file.replace('_anim', '')}`);
    try {
      return {
        file,
        text,
        animations: parseAnimationDocument(text),
        character: parseCharacterDocument(character),
      };
    } catch (error) {
      throw new Error(`${file}: ${error.message}`, { cause: error });
    }
  });
/** Item, projectile and NPC handlers are registered in groups, outside the fighter scripts. */
const { parsePreviewCatalog } = await vite.ssrLoadModule('/src/models/entities.ts');
const { entityHandlers, catalog } = await withPreviewGame(game, (engine, files) => ({
  entityHandlers: new Map(
    [...engine.registered].map(([name, { handlers }]) => [
      name,
      new Set(Object.keys(handlers ?? {})),
    ])
  ),
  catalog: parsePreviewCatalog(
    JSON.stringify(previewCatalog(engine, files, interpolate.interpolatedPose))
  ),
}));
const variants = new Map(
  [
    ...sources.matchAll(
      /registerEntity\(\s*'([a-zA-Z0-9_]+)',\s*characterBuilder\([^;]+?entityLoaders\.get\('([a-zA-Z0-9_]+)'\)!\.handlers/g
    ),
  ].map(([, name, parent]) => [name, parent])
);
const registered = (character) => {
  const seen = new Set();
  while (variants.has(character.name)) {
    if (seen.has(character.name))
      throw new Error('Cyclic variant registration for ' + character.name);
    seen.add(character.name);
    character = { name: variants.get(character.name) };
  }
  return (
    entityHandlers.get(character.name) ??
    new Set(
      members(
        block(
          source(`app/characters/${character.name.toLowerCase()}.ts`),
          `registerEntity('${character.name}', build, {`,
          '});'
        ),
        2
      )
    )
  );
};
const sakurai = block(source('app/src/game/gamemodes.ts'), '  Antistatic: {', '  },');
const sakuraiValue = (name) => Number(sakurai.match(new RegExp(`SAKURAI_${name}: ([\\d.]+)`))[1]);
const checks = {
  'animation types': [
    schema.AnimationTypeNames.map((name, value) => [name, value]),
    await readEnum(animation, 'AnimationType'),
  ],
  'hurtbubble states': [
    schema.HurtbubbleStates.map(({ id, name }) => [name, id]),
    await readEnum(bubbles, 'HurtbubbleState'),
  ],
  'hitbubble types': [
    schema.HitbubbleTypes.map((name, value) => [name, value]),
    await readEnum(bubbles, 'HitbubbleType'),
  ],
  'hitbubble flags': [
    schema.HitbubbleFlags.map(({ name, bit }) => [name, bit]),
    await readEnum(bubbles, 'HitbubbleFlag'),
  ],
  'handler event fields': [schema.HandlerEvents, gameHandlerEvents],
  'handler fields': [
    [...schema.HandlerFields].sort(),
    [...new Set([...gameHandlerEvents, ...sharedHandlers.keys()])].sort(),
  ],
  'animation flags': [
    [...schema.PresenceFlags.animation],
    presenceFlags(/\b(?:\w*[aA]nim\w*|a)\.(?:data\.)?has\('(\w+)'\)/g),
  ],
  'keyframe flags': [
    [...schema.PresenceFlags.keyframe],
    presenceFlags(/objHas\([\w.]*(?:keyframeData|keyframe|kfd), '(\w+)'\)/g),
  ],
  'sakurai angles': [
    { ...schema.Sakurai },
    {
      air: sakuraiValue('AIR'),
      ground: sakuraiValue('ANGLE'),
      min: sakuraiValue('MIN'),
      max: sakuraiValue('MAX'),
    },
  ],
  'stage schema': [
    JSON.parse(readFileSync(resolve(root, 'src/stage/stage.schema.json'), 'utf8')),
    JSON.parse(source('docs/schemas/stage.schema.json')),
  ],
};

let failed = false;
const check = (name, test) => {
  try {
    console.log(`PASS ${name}${test() ?? ''}`);
  } catch (error) {
    failed = true;
    console.error(`FAIL ${name}: ${error.message}`);
  }
};
for (const [name, [ours, theirs]] of Object.entries(checks)) {
  check(name, () => {
    assert.ok(Object.keys(theirs).length > 0, 'nothing found in the game');
    assert.deepEqual(ours, theirs);
  });
}

/** Fail with the first few problems and how many there are. */
const none = (problems) =>
  assert.ok(
    problems.length === 0,
    `${problems.length} found\n  ${problems.slice(0, 20).join('\n  ')}`
  );

const { author } = await vite.ssrLoadModule('/src/author.ts');
const report = await author(['check', '--strict', '--game', game], root);
check('authoring project', () => {
  none(
    report.problems
      .filter((issue) => issue.severity !== 'info')
      .map((issue) => [issue.file, issue.move, issue.path, issue.message].filter(Boolean).join(' '))
  );
  assert.equal(report.entities, characters.length);
  return ' (' + report.entities + ' entities, ' + report.stages + ' stages)';
});

check('character files', () => {
  none(
    characters.flatMap(({ file, text, animations, character }) => [
      ...(files.renderAnimationFile(text, animations) === text ? [] : [`${file} changes on save`]),
      ...Object.entries(animations).flatMap(([name, animation]) => [
        ...lint
          .lintAnimation(character, animation, Object.keys(animations))
          .map(({ keyframe, message }) => `${file} ${name}, keyframe ${keyframe}: ${message}`),
        ...[animation, ...animation.keyframes].flatMap((fields) =>
          Object.keys(fields)
            .filter((key) => !constants.excludeProps.has(key) && !constants.defaultTypes[key])
            .map((key) => `${file} ${name}: no type for "${key}"`)
        ),
      ]),
    ])
  );
});

check('item and NPC imports', () => {
  const assets = characters.filter(({ character }) => character.npc || character.category);
  assert.equal(catalog.entities.length, assets.length);
  for (const { character, animations } of assets) {
    const entity = catalog.entities.find((entry) => entry.character.name === character.name);
    assert.equal(entity?.kind, character.npc ? 'npc' : 'item', character.name);
    assert.deepEqual(entity.animations, animations, character.name);
    if (entity.kind === 'npc') {
      for (const [name, { keyframes }] of Object.entries(animations)) {
        const duration = keyframes.slice(0, -1).reduce((sum, frame) => sum + frame.duration, 0);
        assert.equal(entity.frames[name].length, duration, character.name + ' ' + name);
      }
    }
  }
  return ` (${assets.length} entities)`;
});

check('character handler references', () => {
  none(
    characters.flatMap(({ file, animations, character }) => {
      const custom = registered(character);
      return Object.entries(constants.handlerSuggestions(animations)).flatMap(([slot, names]) =>
        names
          .filter((name) => {
            if (slot === 'if') return !custom.has(name.replace(/^!/, ''));
            if (schema.HitbubbleHandlers.includes(slot)) return !custom.has(name);
            if (sharedHandlers.get(slot)?.includes(name)) return false;
            return (
              !gameHandlerEvents.includes(slot) ||
              (!sharedActions.includes(name) && !custom.has(name))
            );
          })
          .map((name) => `${file}: the game has no "${slot}" handler "${name}"`)
      );
    })
  );
});

check('stage files', () => {
  const directory = 'app/assets/stages';
  none(
    readdirSync(resolve(game, directory)).flatMap((file) => {
      const text = source(`${directory}/${file}`);
      const stage = JSONC.parse(text);
      return [
        ...(stages.renderStageFile(text, stage) === text ? [] : [`${file} changes on save`]),
        ...stages
          .validateStageDocument(stage)
          .map(({ path, message }) => `${file} ${path}: ${message}`),
      ];
    })
  );
});

const warn = console.warn;
console.warn = () => {};
const { groundFrames } = await vite.ssrLoadModule('/src/runtime/ground.ts');
const preview = await comparePreview(
  game,
  { interpolate, characterInfo, stageUtils, groundFrames },
  registered
);
console.warn = warn;
check('character preview', () => {
  none(preview.differences);
  return ` (${preview.frames} frames, ${preview.hits} hitbubbles, ${preview.grounded} grounded frames)`;
});

const { loadAdventure, saveAdventure } = await vite.ssrLoadModule('/src/adventure/files.ts');
check('adventure configuration', () => {
  const { data, revision } = loadAdventure(game);
  saveAdventure(game, data, revision, false);
  return (
    ' (' +
    data.encounters.length +
    ' encounters, ' +
    Object.keys(data.variants).length +
    ' variants, ' +
    Object.keys(data.abilities).length +
    ' abilities)'
  );
});

await vite.close();
process.exitCode = failed ? 1 : 0;
