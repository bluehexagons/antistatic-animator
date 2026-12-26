import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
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
  write('rig_anim.jsonc', JSON.stringify(moves).replace('"damage":6', '"damage": /* power */ 6'));
  mkdirSync(join(root, 'app/assets/stages'), { recursive: true });
  writeFileSync(
    join(root, 'app/assets/stages/arena.json'),
    JSON.stringify(createStageDocument('Arena'))
  );
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

it('indexes paired data, callbacks, references and stages without game modules', async () => {
  expect(await run('list', '--kind', 'fighter')).toMatchObject({
    entries: [{ name: 'Rig', moves: 2, animFile: 'rig_anim.jsonc' }],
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
  expect(read('rig_anim.jsonc')).toContain('/* power */');
  expect(parseJsoncValue(read('rig_anim.jsonc'))).toEqual({
    idle: { ...moves.idle, transition: 'tap', redirect: { jab: 'tap' } },
    tap: { ...moves.jab, transition: 'tap' },
  });
  expect(parseJsoncValue(read('rig.json'))).toEqual({ ...rig, defaultAnimation: 'tap' });
});

it('blocks malformed edits, invalid bodies, missing spawn targets and strict warnings', async () => {
  const body = read('rig.json');
  const source = read('rig_anim.jsonc');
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
    expect(read('rig_anim.jsonc')).toBe(source);
  }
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
  expect(read('twin_anim.json')).toBe(read('rig_anim.jsonc'));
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
  write('rig_anim.jsonc', '{');
  expect(await run('check', 'rig')).toMatchObject({
    ok: false,
    problems: [{ file: 'rig_anim.jsonc' }],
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
