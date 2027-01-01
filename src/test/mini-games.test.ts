import { validateRehearsal } from '../adventure/route';
import { medalGoals, type Adventure } from '../adventure/data';
import { checkLinks } from '../adventure/files';
import { createStageDocument } from '../stage/document';
import { it, expect, vi } from 'vitest';
import { courseHints } from '../adventure/course';
import { recordKeys } from '../adventure/Recorder';
import { matrix, shifted } from '../adventure/matrix';
import type { Rehearsal } from '../adventure/play';

it('checks only active markers and warns about an obstructed shot and an unsafe start', () => {
  const warnings = courseHints(
    {
      label: 'course',
      goal: 'break',
      entrances: [
        { x: 0, y: 0 },
        { x: 10, y: 0 },
      ],
      targets: [
        { x: 120, y: -32, shot: 'Bolt' },
        { x: 500, y: -60 },
        { x: 700, y: -30, fighter: 'Other' },
        { x: 900, y: 0, enabled: 0 },
      ],
    },
    0,
    [{ a: [60, -60], b: [60, 0] }],
    'One'
  );
  expect(warnings).toHaveLength(3);
  expect(warnings.join()).toMatch(/overlap.*opening shot.*outside/);
});
it('checks projectile puzzles from active NPC spawns, even without a player entrance', () => {
  const ground = [{ a: [60, -60], b: [60, 0] }];
  const waves = [
    {
      npcs: [
        { name: 'Drone', count: 1, at: { x: 0, y: 0 } },
        { name: 'Drone', count: 1, at: { x: 90, y: 0 }, enabled: { scale: [0, 1, 1] } },
      ],
    },
  ];
  const fight = {
    goal: 'break',
    label: 'puzzle',
    targets: [{ x: 120, y: -32, shot: 'Pulse' }],
    waves,
  };
  expect(courseHints(fight, 0, ground).join()).toMatch(/opening shot/);
  expect(courseHints({ ...fight, entrances: [{ x: 0, y: 0 }] }, 1, ground)).toEqual([]);
});

it('captures neutral and simultaneous fighter inputs', () => {
  expect(recordKeys(new Set(['KeyA', 'KeyD']))).toEqual({});
  expect(recordKeys(new Set(['KeyS', 'KeyJ']))).toEqual({ vmove: 1, attack: 1 });
});
it('uses each fighter route at each timing, compiling once and reporting failures', async () => {
  const run = vi.fn(async (_root: string, plan: Rehearsal, _game: unknown, compile?: boolean) => {
    const frames = plan.steps![0].frames;
    const ok = plan.players[0] === 'A' || frames === 8;
    return {
      ok,
      outcome: ok ? 'won' : 'active',
      players: [],
      progress: {
        id: 'track',
        encounter: { frames, won: ok ? true : null, total: 2, done: ok ? 2 : 1 },
      },
      compile,
    };
  });
  const report = await matrix(
    '/game',
    {
      encounter: 'track',
      players: ['A'],
      offsets: [-2, 0, 2],
      steps: [{ frames: 4 }],
      routes: { B: [{ frames: 8 }] },
    },
    true,
    undefined,
    ['A', 'B'],
    run
  );
  expect(run.mock.calls.map((c) => c[3])).toEqual([true, false, false, false, false, false]);
  expect(report.ok).toBe(false);
  expect(report.rows[0]).toMatchObject({
    clears: 3,
    timing: { max: 6, min: 2, mean: 4, variance: 8 / 3 },
  });
  expect(report.rows[1].clears).toBe(1);
  expect(() => shifted([{ frames: 5, input: { attack: 1 } }], -1)).toThrow(/opening wait/);
});

it('shifts the opening wait without shortening simultaneous input or hiding an invalid step', async () => {
  const first = { frames: 5, controllers: [{ port: 0, input: { attack: 1 } }] };
  expect(shifted([first], 2)).toEqual([{ frames: 2 }, first]);
  expect(() => shifted([first], -1)).toThrow(/opening wait/);
  expect(shifted([{ frames: 3600 }, { frames: 8 }, first], -10)).toEqual([{ frames: 3598 }, first]);
  const play = vi.fn();
  const plan = {
    encounter: 'race',
    players: ['A'],
    offsets: [2],
    routes: { B: [{ frames: 5, controllers: [{ port: 1, input: { jump: 1 } }] }] },
  };
  await expect(matrix('/game', plan, false, undefined, ['A', 'B'], play)).rejects.toThrow(/port/);
  expect(play).not.toHaveBeenCalled();
});

it('validates single and simultaneous inputs against the selected controllers', () => {
  const run = { encounter: 'volley', players: ['A', 'B'] };
  const first = { port: 0, input: { attack: 1 } };
  const second = { port: 1, input: { hmove: -0.75, shield: 1 } };
  const check = (step: object) => validateRehearsal({ ...run, steps: [{ frames: 3, ...step }] });
  check({ controllers: [first, second] });
  check(second);
  check({ input: { jump: true } });
  for (const invalid of [
    { controllers: [first, first] },
    { controllers: [first], input: {} },
    { controllers: [{ port: 0, input: { jump: -1 } }] },
    { controllers: [{ port: 0 }] },
    { controllers: [{ port: 2, input: {} }] },
    { controller: [first] },
    { input: { shield: 1, shield1: 1 } },
    { input: { hmove: 1.1 } },
    { input: { hmove: true } },
    { input: { atack: 1 } },
  ])
    expect(() => check(invalid)).toThrow(/Step 1/);
});

it('previews four distinct ranks and rejects unreachable launch rules in any difficulty', () => {
  expect(medalGoals([100, 130, 155, 190], 2, true)).toEqual([2, 3, 4, 5]);
  expect(medalGoals([100, 70, 46, 28], 1080, false)).toEqual([1080, 756, 496, 302]);
  const project = {
    stages: new Map([['stages/room.json', createStageDocument('Room')]]),
    pairs: [],
    problems: [],
  };
  const game: Adventure = {
    campaign: { title: 'demo', help: 'intro', nodes: [] },
    abilities: {},
    variants: {},
    encounters: [
      {
        id: 'launch',
        level: {
          site: 'yard',
          pieces: [{ kind: 'girder', left: -220, right: 220, y: 0 }],
        },
        kind: 'minigame',
        goal: 'aim',
        title: 'launch',
        score: 'distance',
        medals: [100, 120, 150, 200],
        fight: {
          goal: 'sport',
          label: 'distance',
          entrances: [-44, 44, -90, 90].map((x) => ({ x, y: -14 })),
          timeLimit: 300,
          sport: { mode: 'launch', target: 6, charge: 30, maxHits: 3 },
        },
      },
    ],
  };
  const sport = game.encounters[0].fight.sport!;
  checkLinks(game, project);
  const deck = game.encounters[0].level!.pieces[0];
  deck.left = -210;
  expect(() => checkLinks(game, project)).toThrow(/one clear deck/);
  deck.left = -220;
  sport.maxHits = 4;
  expect(() => checkLinks(game, project)).toThrow(/hit count/);
  sport.maxHits = 3;
  sport.target = { scale: [6, 8, 10, 6, 8, 150] };
  expect(() => checkLinks(game, project)).toThrow(/launch distance/);
});

it('allows fixed shelves above the egg drop zone and keeps a floor under every drop', () => {
  const project = { stages: new Map(), pairs: [], problems: [] };
  const game: Adventure = {
    campaign: { title: 'demo', help: 'intro', nodes: [] },
    abilities: {},
    variants: {},
    encounters: [
      {
        id: 'catch',
        kind: 'minigame',
        goal: 'aim',
        title: 'catch',
        score: 'points',
        level: {
          site: 'dock',
          pieces: [
            { kind: 'pier', left: -245, right: 245, y: 0 },
            { kind: 'walk', left: -105, right: 23, y: -90 },
          ],
        },
        fight: {
          goal: 'sport',
          label: 'catch',
          timeLimit: 600,
          entrances: [-44, 44, -90, 90].map((x) => ({ x, y: -14 })),
          sport: { mode: 'egg', target: 5 },
        },
      },
    ],
  };
  checkLinks(game, project);
  const [deck, shelf] = game.encounters[0].level!.pieces;
  deck.right = 200;
  expect(() => checkLinks(game, project)).toThrow(/egg drop zone/);
  deck.right = 245;
  shelf.kind = 'pier';
  expect(() => checkLinks(game, project)).toThrow(/egg drop zone/);
});
