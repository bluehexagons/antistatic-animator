import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { openAdventure } from '../adventure/files';
import { author } from '../author';
import { applyPatch, pointer } from '../animator/operations/document-patch';
import { frameData } from '../animator/operations/frame-data';
import { parseJsoncValue } from '../animator/parsing';
import { createStageDocument } from '../stage/document';

let root: string;
let data: string;
const run = (...args: string[]) => author(['--game', '.', ...args], root);
const read = (name: string) => readFileSync(join(data, name), 'utf8');
const write = (name: string, text: string) => writeFileSync(join(data, name), text);
const pose = [0, 0, 4, 1];
const rig = {
  name: 'Rig',
  width: 8,
  defaultAnimation: 'jab',
  hurtbubbles: [{ name: 'body', i1: 0, i2: 0, z: 0 }],
};
const moves = {
  idle: {
    transition: 'jab',
    redirect: { jab: 'jab' },
    heldAnimation: 'jab',
    keyframes: [{ duration: 3, hurtbubbles: pose }, { duration: 1 }],
  },
  jab: {
    transition: 'jab',
    iasa: 2,
    keyframes: [
      {
        duration: 4,
        hurtbubbles: pose,
        hitbubbles: [{ radius: 3, damage: 6, start: 1, end: 3, next: true }],
      },
      { duration: 3, hurtbubbles: [8, 0, 4, 1], start: 'launch' },
      { duration: 1, hurtbubbles: pose },
    ],
  },
};

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'animator-'));
  data = join(root, 'app/characters/data');
  mkdirSync(data, { recursive: true });
  write('rig.json', JSON.stringify(rig).replace('"width":8', '"width": /* world */ 8'));
  write('rig_anim.json', JSON.stringify(moves).replace('"damage":6', '"damage": /* power */ 6'));
  mkdirSync(join(root, 'app/assets/stages'), { recursive: true });
  writeFileSync(
    join(root, 'app/assets/stages/arena.json'),
    JSON.stringify(createStageDocument('Arena'))
  );
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

it('rejects an incomplete pair in both preview and write mode', async () => {
  rmSync(join(data, 'rig_anim.json'));
  const patch = JSON.stringify([{ op: 'add', path: '/jab', value: moves.jab }]);
  for (const flags of [[], ['--write']])
    expect(await run('patch', 'Rig', 'moves', patch, ...flags)).toMatchObject({
      ok: false,
      written: false,
      problems: expect.arrayContaining([
        expect.objectContaining({ message: expect.stringContaining('Missing animation file') }),
      ]),
    });
  expect(existsSync(join(data, 'rig_anim.json'))).toBe(false);
});

it('indexes paired data, callbacks, references and stages without game modules', async () => {
  expect(await run('list', '--kind', 'fighter')).toMatchObject({
    entries: [{ name: 'Rig', moves: 2, animFile: 'rig_anim.json' }],
  });
  expect(await run('find', 'arena main-platform', '--kind', 'stage')).toMatchObject({
    results: [expect.objectContaining({ selection: { kind: 'collision', id: 'main-platform' } })],
  });
  expect(await run('find', 'rig LAUNCH')).toMatchObject({
    results: [{ entity: 'Rig', move: 'jab', keyframe: 1 }],
  });
  expect(await run('find', 'defaultAnimation jab')).toMatchObject({
    results: [{ file: 'rig.json', reference: true }],
  });
  expect(await run('check', '--strict')).toMatchObject({
    ok: true,
    entities: 1,
    stages: 1,
    problems: [],
  });
  expect(await run('inspect', 'rig', 'jab')).toMatchObject({
    move: {
      frames: {
        duration: 7,
        windup: 1,
        recovery: 2,
        interruptibleFrom: 6,
        windows: [
          { first: 2, last: 3 },
          { first: 5, last: 5 },
        ],
      },
      bodyReferences: [{ field: 'defaultAnimation' }],
      incoming: expect.arrayContaining([
        expect.objectContaining({ move: 'idle', field: 'transition' }),
      ]),
    },
  });
});

it('samples playable ticks including generated hitbubbles but excludes the destination', async () => {
  expect(await run('frame', 'Rig', 'jab', '1')).toMatchObject({ keyframe: 0, tick: 0, hits: [] });
  expect(await run('frame', 'Rig', 'jab', '5')).toMatchObject({
    keyframe: 1,
    tick: 0,
    hits: [{ data: { damage: 6 }, radius: 3 }],
  });
  expect(await run('frame', 'Rig', 'jab', '6')).toMatchObject({ keyframe: 1, tick: 1, hits: [] });
  await expect(run('frame', 'Rig', 'jab', '8')).rejects.toThrow('playable');
  expect(
    frameData({
      iasa: -3,
      keyframes: [
        { duration: 4, hitbubbles: [{ start: 3 }] },
        { duration: 2, hitbubbles: true },
        { duration: 1 },
      ],
    })
  ).toMatchObject({ duration: 6, interruptibleFrom: 4, windows: [{ first: 4, last: 6 }] });
});

it('previews changes and requires a fresh revision for guarded writes', async () => {
  const original = read('rig.json');
  const patch = JSON.stringify([
    { op: 'test', path: '/width', value: 8 },
    { op: 'replace', path: '/width', value: 12 },
  ]);
  const preview = await run('patch', 'Rig', 'body', patch);
  expect(preview).toMatchObject({
    ok: true,
    written: false,
    changes: ['rig.json'],
    summary: [{ before: 8, value: 12 }],
  });
  expect(read('rig.json')).toBe(original);
  if (!preview.revision) throw new Error('No revision');
  const args = ['patch', 'Rig', 'body', patch, '--expect', preview.revision, '--write'];
  expect(await run(...args)).toMatchObject({ written: true });
  expect(read('rig.json')).toBe(original.replace('*/ 8', '*/ 12'));
  await expect(run(...args)).rejects.toThrow('Revision changed');
  await expect(run('patch', 'Rig', 'body', patch, '--write')).rejects.toThrow('Precondition');
});

it('renames local targets and self references while preserving JSONC and foreign names', async () => {
  expect(await run('rename', 'Rig', 'jab', 'tap', '--write')).toMatchObject({
    ok: true,
    written: true,
  });
  expect(read('rig_anim.json')).toContain('/* power */');
  expect(parseJsoncValue(read('rig_anim.json'))).toEqual({
    idle: { ...moves.idle, transition: 'tap', redirect: { jab: 'tap' } },
    tap: { ...moves.jab, transition: 'tap' },
  });
  expect(parseJsoncValue(read('rig.json'))).toEqual({ ...rig, defaultAnimation: 'tap' });
});

it('blocks malformed edits, invalid bodies, missing spawn targets and strict warnings', async () => {
  const body = read('rig.json');
  const source = read('rig_anim.json');
  for (const [target, path, value, op = 'replace'] of [
    ['body', '/width', -2],
    ['moves', '/jab/keyframes/0/hitbubbles', [null]],
    ['moves', '/jab/keyframes/0/duration', -1],
    ['moves', '/jab/transition', 'missing'],
    ['moves', '/jab/keyframes/1/start', 'fireShot'],
    ['body', '/action', { kind: 'fire', projectile: { name: 'Lost' } }, 'add'],
  ]) {
    const result = await run(
      'patch',
      'Rig',
      String(target),
      JSON.stringify([{ op, path, value }]),
      '--write',
      '--strict'
    );
    expect(result).toMatchObject({ ok: false, written: false });
    expect(read('rig.json')).toBe(body);
    expect(read('rig_anim.json')).toBe(source);
  }
});

it('keeps unplayable fighter poses and grips out of live files without strict mode', async () => {
  const source = read('rig_anim.json');
  const body = read('rig.json');
  for (const keyframes of [
    [{ duration: 2, hurtbubbles: pose }],
    [{ duration: 2 }, { duration: 1, hurtbubbles: pose }],
  ]) {
    const patch = [{ op: 'replace', path: '/jab/keyframes', value: keyframes }];
    expect(await run('patch', 'Rig', 'moves', JSON.stringify(patch), '--write')).toMatchObject({
      ok: false,
      written: false,
    });
  }
  const value = { point: 0, forward: 'jab', up: 'idle', x: 'invalid' };
  const patch = [{ op: 'add', path: '/itemGrip', value }];
  const result = await run('patch', 'Rig', 'body', JSON.stringify(patch), '--write');
  expect(result).toMatchObject({
    ok: false,
    written: false,
    problems: expect.arrayContaining([expect.objectContaining({ path: 'itemGrip.x' })]),
  });
  expect(read('rig_anim.json')).toBe(source);
  expect(read('rig.json')).toBe(body);
});

it('validates changes against the stage schema before writing', async () => {
  const edit = (value: unknown) =>
    run(
      'patch',
      'stages/arena',
      'stage',
      JSON.stringify([{ op: 'replace', path: '/order', value }]),
      '--write'
    );
  expect(await edit('bad')).toMatchObject({ ok: false, written: false });
  expect(await edit(3)).toMatchObject({ ok: true, written: true });
  expect(await run('inspect', 'stages/arena')).toMatchObject({ stage: { order: 3 } });
});

it('clones a pair only after checking both filenames and the entity name', async () => {
  expect(await run('clone', 'Rig', 'Twin')).toMatchObject({
    written: false,
    changes: ['twin.json', 'twin_anim.json'],
  });
  expect(existsSync(join(data, 'twin.json'))).toBe(false);
  expect(await run('clone', 'Rig', 'Twin', '--write')).toMatchObject({ ok: true, written: true });
  expect(read('twin_anim.json')).toBe(read('rig_anim.json'));
  expect(parseJsoncValue(read('twin.json'))).toEqual({ ...rig, name: 'Twin' });
  write('taken_anim.jsonc', '{}');
  await expect(run('clone', 'Rig', 'Taken', '--write')).rejects.toThrow('already exists');
  expect(existsSync(join(data, 'taken.json'))).toBe(false);
  await expect(run('clone', 'Rig', '../escape', '--write')).rejects.toThrow('letter');
  expect(await run('check')).toMatchObject({ ok: false, problems: [{ file: 'taken_anim.jsonc' }] });
});

it('finds unresolved entity references and reports malformed data by filename', async () => {
  write(
    'rig.json',
    JSON.stringify({ ...rig, action: { kind: 'fire', projectile: { name: 'Spark' } } })
  );
  expect(await run('find', 'Spark')).toMatchObject({
    results: [{ detail: 'action.projectile.name → Spark' }],
  });
  expect(await run('check', 'Rig')).toMatchObject({
    ok: false,
    problems: [{ path: 'action.projectile.name' }],
  });
  write('rig_anim.json', '{');
  expect(await run('check', 'rig')).toMatchObject({
    ok: false,
    problems: [{ file: 'rig_anim.json' }],
  });
});

it('applies escaped pointers and array insertions without mutating the source', () => {
  const key = 'a~/b';
  const source = { [key]: [1, 2] };
  const path = pointer([key]);
  expect(
    applyPatch(source, [
      { op: 'add', path: path + '/1', value: 0 },
      { op: 'remove', path: path + '/0' },
      { op: 'add', path: path + '/-', value: 3 },
    ])
  ).toEqual({ [key]: [0, 2, 3] });
  for (const bad of [
    '/constructor',
    '/__proto__',
    '/noSuchField',
    path + '/4',
    path + '/-',
    path + '/01',
  ]) {
    expect(() => applyPatch(source, [{ op: 'replace', path: bad, value: 4 }])).toThrow();
  }
  expect(() => applyPatch(source, [{ op: 'replace', path, value: Infinity }])).toThrow('finite');
  expect(source[key]).toEqual([1, 2]);
});

it('checks shot and burst roles, validates opening blast data and protects the role on edits', async () => {
  const projectile = {
    ...rig,
    name: 'Spark',
    type: 1,
    projectileKind: 'burst',
    defaultAnimation: 'airborne',
  };
  const hit = {
    radius: 3,
    color: [0, 0, 0, 1],
    damage: 1,
    angle: 20,
    growth: 1,
    knockback: 5,
    effect: 'fire',
  };
  const action = { kind: 'fire', projectile: { name: 'Spark' } };
  write('spark.json', JSON.stringify(projectile));
  write(
    'spark_anim.json',
    JSON.stringify({
      airborne: {
        keyframes: [{ duration: 3, hurtbubbles: pose, hitbubbles: [hit] }, { duration: 1 }],
      },
    })
  );
  write('rig.json', JSON.stringify({ ...rig, action }));
  expect(await run('check', 'Rig')).toMatchObject({
    ok: false,
    problems: [{ path: 'action.projectile.name' }],
  });
  expect(await run('check', 'Spark')).toMatchObject({ ok: true });
  expect(await run('clone', 'Spark', 'Flame')).toMatchObject({
    summary: { registration: 'burstNames' },
  });
  const patch = (field: string, path: string, value: unknown) =>
    run('patch', 'Spark', field, JSON.stringify([{ op: 'replace', path, value }]), '--write');
  expect(await patch('moves', '/airborne/keyframes/0/hitbubbles/0/effect', 'mist')).toMatchObject({
    ok: false,
    written: false,
  });
  await expect(patch('body', '/projectileKind', 'shot')).rejects.toThrow('projectileKind');
  write('spark.json', JSON.stringify({ ...projectile, projectileKind: 'shot' }));
  expect(await run('check', '--strict')).toMatchObject({ ok: true });
  write('rig.json', JSON.stringify({ ...rig, trap: { burst: 'Spark' } }));
  expect(await run('check', 'Rig')).toMatchObject({
    ok: false,
    problems: [{ path: 'trap.burst' }],
  });
  write('spark.json', JSON.stringify({ ...projectile, projectileKind: undefined }));
  expect(await run('check', '--strict')).toMatchObject({ ok: true });
});

it('does not write a no-op patch or reformat unrelated pose data', async () => {
  const stage = join(root, 'app/assets/stages/arena.json');
  const original = readFileSync(stage, 'utf8');
  expect(
    await run(
      'patch',
      'stages/arena',
      'stage',
      '[{"op":"test","path":"/order","value":0}]',
      '--write'
    )
  ).toMatchObject({ written: false, changes: [] });
  expect(readFileSync(stage, 'utf8')).toBe(original);
  const text = JSON.stringify(moves, null, 2);
  write('rig_anim.json', text);
  expect(
    await run('patch', 'Rig', 'moves', '[{"op":"replace","path":"/jab/iasa","value":1}]', '--write')
  ).toMatchObject({ ok: true, written: true });
  expect(read('rig_anim.json')).toBe(text.replace('"iasa": 2', '"iasa": 1'));
});

it('edits JSONC files but reports extensions the game skips in strict mode', async () => {
  const stage = join(root, 'app/assets/stages/arena.json');
  renameSync(stage, stage + 'c');
  for (const name of ['rig.json', 'rig_anim.json'])
    renameSync(join(data, name), join(data, name + 'c'));
  expect(await run('check', 'Rig', '--strict')).toMatchObject({
    ok: false,
    problems: [
      { file: 'rig.jsonc', severity: 'warn' },
      { file: 'rig_anim.jsonc', severity: 'warn' },
    ],
  });
  expect(await run('check', 'stages/arena', '--strict')).toMatchObject({
    ok: false,
    problems: [{ file: 'stages/arena.jsonc', severity: 'warn' }],
  });
  expect(await run('rename', 'Rig', 'jab', 'tap', '--write')).toMatchObject({
    ok: true,
    written: true,
  });
  expect(read('rig_anim.jsonc')).toContain('/* power */');
  expect(existsSync(join(data, 'rig_anim.json'))).toBe(false);
});

it('rejects a scoped write when two animation files compete for the selected body', async () => {
  const text = read('rig_anim.json');
  write('rig_anim.jsonc', text);
  expect(await run('check', 'Rig')).toMatchObject({ ok: false });
  expect(await run('rename', 'Rig', 'jab', 'tap', '--write')).toMatchObject({
    ok: false,
    written: false,
  });
  expect(read('rig_anim.json')).toBe(text);
  expect(read('rig_anim.jsonc')).toBe(text);
});

it('rejects conflicting bodies and misleading filenames in the scoped check', async () => {
  write('other.json', JSON.stringify(rig));
  write('other_anim.json', JSON.stringify(moves));
  expect(await run('check', 'other')).toMatchObject({ ok: false });
  expect(await run('check', 'rig')).toMatchObject({ ok: false });
  write('other.json', JSON.stringify({ ...rig, name: 'Another' }));
  expect(await run('check', 'other', '--strict')).toMatchObject({ ok: false });
});

it('protects the implicit opening and fighter item action poses', async () => {
  write('rig.json', JSON.stringify({ ...rig, defaultAnimation: undefined }));
  await expect(run('rename', 'Rig', 'idle', 'step')).rejects.toThrow('requires idle');
  write('rig.json', JSON.stringify({ ...rig, itemGrip: { point: 9, up: 'idle', forward: 'jab' } }));
  expect(await run('check', 'Rig')).toMatchObject({
    ok: false,
    problems: expect.arrayContaining([
      expect.objectContaining({ path: 'itemGrip.point' }),
      expect.objectContaining({ move: 'crouched' }),
    ]),
  });
});

it('compares reach and frame windows without changing the move', async () => {
  expect(await run('analyze', 'Rig', 'jab')).toMatchObject({
    ok: true,
    bounds: { left: -3, right: 3 },
    markers: expect.arrayContaining([
      expect.objectContaining({ kind: 'Hit', first: 2 }),
      expect.objectContaining({ kind: 'Callback', first: 5 }),
    ]),
  });
});
it('maps defense, effects and contact callbacks to playable frame numbers', async () => {
  const jab = {
    ...moves.jab,
    itanEnd: 1,
    invinStart: 3,
    invinEnd: 4,
    armored: true,
    armorStart: 5,
    events: [
      { effect: 'glow', start: 1, end: 5 },
      { effect: 'glow', when: 'hitbubbles' },
    ],
    keyframes: [
      {
        ...moves.jab.keyframes[0],
        spawn: { name: 'Spark' },
        hitbubbles: [{ radius: 3, start: 1, end: 3, onHit: 'bounce' }],
      },
      ...moves.jab.keyframes.slice(1),
    ],
  };
  write('rig_anim.json', JSON.stringify({ ...moves, jab }));
  expect(await run('analyze', 'Rig', 'jab')).toMatchObject({
    markers: expect.arrayContaining([
      { kind: 'Defense', label: 'intangible', first: 1, last: 2 },
      { kind: 'Defense', label: 'invincible', first: 4, last: 5 },
      { kind: 'Defense', label: 'armored', first: 1, last: 7 },
      { kind: 'Effect', label: 'glow', first: 2, last: 5 },
      { kind: 'Effect', label: 'glow on hitbubbles', first: 2, last: 4 },
      { kind: 'Callback', label: 'onHit → bounce', first: 2, last: 3 },
      { kind: 'Spawn', label: 'Spark', first: 1, last: 1 },
    ]),
  });
});
it('reviews a guarded multi-document batch and rejects stale inputs or failed tests before any write', async () => {
  await run('clone', 'Rig', 'Twin', '--write');
  const edits = [
    { target: 'Rig', field: 'body', patch: [{ op: 'replace', path: '/width', value: 11 }] },
    {
      target: 'Twin',
      field: 'moves',
      patch: [{ op: 'replace', path: '/jab/keyframes/0/hitbubbles/0/damage', value: 12 }],
    },
  ];
  const args = ['batch', JSON.stringify(edits)];
  const plan = await run(...args);
  if (!('revision' in plan)) throw new Error('Expected preview');
  expect(plan).toMatchObject({ written: false, changes: ['rig.json', 'twin_anim.json'] });
  const original = read('rig.json');
  await expect(run(...args, '--write')).rejects.toThrow(/expect/);
  await expect(
    run(
      'batch',
      JSON.stringify([
        ...edits,
        { ...edits[0], patch: [{ op: 'test', path: '/width', value: 19 }] },
      ])
    )
  ).rejects.toThrow();
  write('twin.json', read('twin.json') + ' ');
  await expect(run(...args, '--expect', String(plan.revision), '--write')).rejects.toThrow(
    /Revision/
  );
  expect(read('rig.json')).toEqual(original);
  const second = await run(...args);
  expect(
    await run(...args, '--expect', String('revision' in second && second.revision), '--write')
  ).toMatchObject({ written: true });
  expect(read('rig.json')).toContain('/* world */ 11');
  expect(read('twin_anim.json')).toContain('/* power */ 12');
});
it('targets the same JSONC stage by stem or full path in a batch', async () => {
  const stage = join(root, 'app/assets/stages/arena.json');
  renameSync(stage, stage + 'c');
  const operations = [
    {
      target: 'stages/arena',
      field: 'stage',
      patch: [{ op: 'replace', path: '/order', value: 2 }],
    },
    {
      target: 'stages/arena.jsonc',
      field: 'stage',
      patch: [
        { op: 'test', path: '/order', value: 2 },
        { op: 'replace', path: '/order', value: 3 },
      ],
    },
  ];
  const args = ['batch', JSON.stringify(operations)];
  const plan = await run(...args);
  expect(plan).toMatchObject({ ok: true, changes: ['stages/arena.jsonc'] });
  expect(
    await run(...args, '--write', '--expect', String('revision' in plan && plan.revision))
  ).toMatchObject({ written: true });
  expect(await run('inspect', 'stages/arena')).toMatchObject({ stage: { order: 3 } });
  expect(existsSync(stage)).toBe(false);
});

it('registers a fighter variant without overwriting unrelated declarations', async () => {
  await run('clone', 'Rig', 'Twin', '--write');
  mkdirSync(join(root, 'app/src/game'), { recursive: true });
  const roster = join(root, 'app/src/game/characters.ts');
  const comment = "// export const characters: string[] = ['Rig'];";
  writeFileSync(roster, comment + "\nexport const characters: string[] = ['Rig'];");
  const module = join(root, 'app/characters/rig.ts');
  writeFileSync(
    module,
    "import { registerEntity } from '../src/game/entities.js';\nconst build = characterBuilder('Rig', { init });\nregisterEntity('Rig', build, {});"
  );
  const plan = await run('register', 'Twin', 'Rig');
  expect(readFileSync(roster, 'utf8')).not.toContain('Twin');
  expect(
    await run(
      'register',
      'Twin',
      'Rig',
      '--write',
      '--expect',
      String('revision' in plan && plan.revision)
    )
  ).toMatchObject({ written: true });
  expect(readFileSync(roster, 'utf8')).toBe(
    comment + "\nexport const characters: string[] = ['Rig', 'Twin'];"
  );
  expect(readFileSync(module, 'utf8')).toContain("characterBuilder('Twin', { init })");
  expect(await run('audit', 'Twin')).toMatchObject({ ok: true });
  await expect(run('register', 'Twin', 'Rig')).rejects.toThrow(/registered/);
});

it('previews and writes an adventure only against the same document and patch', async () => {
  const file = join(root, 'app/assets/adventure.json');
  const schema = join(root, 'app/assets/adventure.schema.json');
  const archive = {
    version: 1,
    encounters: [
      {
        id: 'gate',
        stage: 'Arena',
        fight: { goal: 'defeat', fighters: [{ character: 'Rig', variant: 'heavy', marked: true }] },
      },
    ],
    campaign: { nodes: [{ id: 'gate', encounter: 'gate', after: [] }] },
    variants: { heavy: { base: 'Rig', moves: { idle: 'jab' } } },
    abilities: {},
  };
  const raw = JSON.stringify(archive);
  writeFileSync(file, raw);
  writeFileSync(schema, JSON.stringify({ type: 'object', properties: { version: { const: 1 } } }));
  const patch = JSON.stringify([
    { op: 'replace', path: '/variants/heavy/moves/idle', value: 'idle' },
  ]);
  const preview = await run('adventure', patch);
  expect(preview).toMatchObject({ ok: true, written: false });
  expect(readFileSync(file, 'utf8')).toBe(raw);
  const apply = () => run('adventure', patch, '--expect', preview.revision!, '--write');
  await expect(run('adventure', patch, '--write')).rejects.toThrow(/expect/);
  await expect(run('adventure', patch.replace('"idle"', '"unknown"'))).rejects.toThrow(
    /Unknown move/
  );
  await expect(
    run('adventure', JSON.stringify([{ op: 'replace', path: '/version', value: 2 }]))
  ).rejects.toThrow(/version/);
  writeFileSync(file, JSON.stringify({ ...archive, version: 2 }));
  expect(() => openAdventure(root)).toThrow(/version/);
  await expect(
    run('adventure', JSON.stringify([{ op: 'replace', path: '/version', value: 1 }]))
  ).resolves.toMatchObject({ ok: true });
  writeFileSync(file, raw + ' ');
  await expect(apply()).rejects.toThrow(/expect/);
  writeFileSync(file, raw);
  expect(await apply()).toMatchObject({ ok: true, written: true });
  expect(JSON.parse(readFileSync(file, 'utf8')).variants.heavy.moves.idle).toBe('idle');
});

it('checks adventure references against locally registered playable content without running the game', async () => {
  const app = join(root, 'app');
  const assets = join(app, 'assets');
  const src = join(app, 'src/game');
  for (const dir of [src, join(assets, 'models'), join(assets, 'audio')])
    mkdirSync(dir, { recursive: true });
  const roster = join(src, 'characters.ts');
  writeFileSync(
    roster,
    "throw Error('never run project code'); export const characters: string[]=['Rig']"
  );
  const model = join(assets, 'models/cap.obj');
  writeFileSync(model, 'o Cap\n');
  writeFileSync(
    join(assets, 'audio/sfx.jsonc'),
    JSON.stringify({
      sfx: {
        click: { files: ['tap.ogg'] },
        theme: { bus: 'music', files: ['title.ogg'] },
      },
    })
  );
  write(
    'rig.json',
    JSON.stringify({
      ...rig,
      itemGrip: { point: 0 },
      hurtbubbles: [{ ...rig.hurtbubbles[0], prefab: { models: [{ name: 'Cap' }] } }],
    })
  );
  const file = join(assets, 'adventure.json');
  writeFileSync(
    join(assets, 'adventure.schema.json'),
    JSON.stringify({ type: 'object', definitions: { itemMove: { enum: ['grabItem'] } } })
  );
  const raw = JSON.stringify({
    version: 1,
    encounters: [
      {
        id: 'gate',
        stage: 'Arena',
        fight: {
          goal: 'defeat',
          fighters: [{ character: 'Rig', marked: true, variant: 'heavy' }],
          phases: [{ id: 'red', damage: 20, abilities: ['dash'] }],
        },
      },
    ],
    campaign: { nodes: [{ id: 'start', encounter: 'gate', after: [] }] },
    variants: { heavy: { base: 'Rig', attachments: [{ bone: 'body', model: 'Cap' }] } },
    abilities: {
      dash: {
        on: 'start',
        phase: 'red',
        move: 'grabItem',
        actions: [
          { type: 'sound', name: 'click' },
          { type: 'move', name: 'jab' },
        ],
      },
    },
  });
  writeFileSync(file, raw);
  expect(openAdventure(root).catalog).toMatchObject({
    fighter: ['Rig'],
    sounds: ['click'],
    models: expect.arrayContaining(['Cap']),
  });
  await expect(run('adventure')).resolves.toMatchObject({ ok: true });
  const edit = (path: string, value: string) =>
    run('adventure', JSON.stringify([{ op: 'replace', path, value }]));
  await expect(edit('/abilities/dash/phase', 'blue')).rejects.toThrow(/phase/);
  await expect(edit('/abilities/dash/move', 'missing')).rejects.toThrow(/Unknown move/);
  await expect(edit('/abilities/dash/actions/1/name', 'missing')).rejects.toThrow(/Unknown move/);
  await expect(edit('/abilities/dash/actions/0/name', 'theme')).rejects.toThrow(/Unknown sound/);
  writeFileSync(model, 'o LongHat\n');
  await expect(run('adventure')).rejects.toThrow(/Unknown model/);
  writeFileSync(roster, "export const characters = ['Other']");
  await expect(run('adventure')).rejects.toThrow(/Unknown fighter/);
  expect(readFileSync(file, 'utf8')).toBe(raw);
});
