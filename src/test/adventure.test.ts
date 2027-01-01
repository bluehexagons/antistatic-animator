import { checkPieces, outline, landingY, supports, surfaces } from '../adventure/level';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';
import { reachable, scaled, type Adventure, type ChapterNode } from '../adventure/data';
import { checkLinks } from '../adventure/files';
import { rehearse } from '../adventure/play';
import type { AntistaticProcessManager } from '../runtime/antistatic';
import { createStageDocument } from '../stage/document';
import type { Project } from '../animator/project';

const node = (id: string, after: string[] = [], requires: string[] = []): ChapterNode => ({
  id,
  encounter: id,
  dialogue: 'intro',
  after,
  requires,
});
const nodes = [
  node('a'),
  node('b', ['a']),
  node('c', ['a']),
  node('d', ['b', 'c']),
  node('e', [], ['b', 'c']),
];
it('distinguishes branches from mandatory checkpoints', () => {
  expect(reachable(nodes, new Set(['a', 'c'])).map((n) => n.id)).toEqual(['a', 'b', 'c', 'd']);
  expect(reachable(nodes, new Set(['a', 'c', 'b']))).toEqual(nodes);
  expect(scaled({ scale: [30, 40, 50] }, 4)).toBe(40);
  expect(scaled({ scale: [1, 2, 3, 4, 5, 6] }, 4)).toBe(5);
});
it('fits sloped decks, connected ramps and full height wall faces', () => {
  const fail = (reason: string) => {
    throw Error(reason);
  };
  const deck = { kind: 'pier', left: -180, right: 180, y: 45, rise: 90 } as const;
  const wall = { kind: 'scaffold', left: 230, right: 326, y: -270, height: 320 } as const;
  const lower = { kind: 'walk', left: -220, right: -20, y: -80, rise: 90 } as const;
  const upper = { kind: 'walk', left: -20, right: 190, y: -170, rise: -60 } as const;
  checkPieces([deck, wall, lower, upper], fail);
  expect(landingY(deck, 90)).toBe(-22.5);
  expect(outline(deck)[1]).toEqual([360, -90]);
  expect(outline(wall)).toEqual([
    [0, 0],
    [96, 0],
    [96, 288],
    [70, 320],
    [26, 320],
    [0, 288],
  ]);
  expect(() => checkPieces([deck, wall, { ...lower, y: -79 }, upper], fail)).toThrow(/Overlapping/);
  expect(() => checkPieces([deck, { ...wall, left: 160 }], fail)).toThrow(/Overlapping/);
  expect(() => checkPieces([deck, { ...wall, rise: 2 }], fail)).toThrow(/rise/);
  expect(() => checkPieces([{ ...deck, rise: -91 }], fail)).toThrow(/rise/);
  expect(() => checkPieces([deck, { ...wall, height: undefined }], fail)).toThrow(/height/);
});

it('leaves bay interiors open and tests both landings and the entire lift path', () => {
  const fail = (why: string) => {
    throw Error(why);
  };
  const room = {
    kind: 'bay',
    left: 20,
    right: 340,
    y: -210,
    height: 240,
    wall: 'right',
    roof: 200,
  } as const;
  const lift = {
    kind: 'lift',
    left: 134,
    right: 240,
    y: -100,
    travel: { x: -50, y: 55, ticks: 140 },
  } as const;
  const ramp = { kind: 'walk', left: -80, right: 20, y: 5, rise: -25, decking: 'pipes' } as const;
  checkPieces([room, ramp, lift], fail);
  expect(surfaces(room)).toEqual([
    [
      [320, 0],
      [120, 0],
    ],
    [
      [264, 240],
      [0, 240],
    ],
  ]);
  expect(surfaces({ ...room, wall: 'left', roof: undefined })).toEqual([
    [
      [0, 0],
      [56, 0],
    ],
    [
      [56, 240],
      [320, 240],
    ],
  ]);
  expect(supports(room, 170, -210, true)).toBe(true);
  expect(supports(room, 170, 30, true)).toBe(true);
  expect(supports(room, 120, -210, true)).toBe(false);
  expect(supports(room, 300, 30, true)).toBe(false);
  expect(supports(room, 210, -170, false)).toBe(false);
  expect(supports(room, 210, -10, false)).toBe(true);
  expect(() => checkPieces([room, { ...ramp, y: 6 }], fail)).toThrow(/Overlapping/);
  expect(() => checkPieces([room, { ...lift, travel: { ...lift.travel, y: -135 } }], fail)).toThrow(
    /Overlapping/
  );
  expect(() => checkPieces([room, { ...lift, travel: { ...lift.travel, x: 50 } }], fail)).toThrow(
    /Overlapping/
  );
  expect(() => checkPieces([{ ...room, roof: 321 }], fail)).toThrow(/roof/);
  expect(() => checkPieces([{ ...room, decking: 'rack' }], fail)).toThrow(/decking/);
});

it('checks modular landings and lift travel without a stage catalog', () => {
  const project: Project = { stages: new Map(), pairs: [], problems: [] };
  const data: Adventure = {
    campaign: { title: 'demo', help: 'intro', nodes: [node('a')] },
    abilities: {},
    variants: {},
    encounters: [
      {
        id: 'a',
        title: 'test',
        goal: 'test',
        level: {
          site: 'yard',
          pieces: [
            { kind: 'girder', left: -200, right: 200, y: 0 },
            { kind: 'lift', left: 30, right: 130, y: -140, travel: { x: 0, y: 55, ticks: 120 } },
          ],
        },
        fight: {
          goal: 'route',
          label: 'test',
          entrances: [-120, 120, -60, 60].map((x) => ({ x, y: -16 })),
          targets: [{ x: 0, y: 0, grounded: true }],
        },
      },
    ],
  };
  checkLinks(data, project);
  const row = data.encounters[0];
  row.fight.targets![0].y = { scale: [0, 0, 0, 0, 0, 8] };
  expect(() => checkLinks(data, project)).toThrow(/landing/);
  row.level!.pieces[1].travel!.y = 160;
  expect(() => checkLinks(data, project)).toThrow(/Overlapping/);
  row.stage = 'Room';
  expect(() => checkLinks(data, project)).toThrow(/stage or a level/);
});

it('checks co-op cells, links and missing goals', () => {
  const project: Project = {
    stages: new Map([['stages/room.json', createStageDocument('Room')]]),
    pairs: [],
    problems: [],
  };
  const data: Adventure = {
    campaign: { title: 'demo', help: 'intro', nodes: [node('a')] },
    variants: {},
    abilities: {},
    encounters: [
      {
        id: 'a',
        title: 'room',
        stage: 'Room',
        goal: 'test',
        fight: {
          goal: 'break',
          label: 'count',
          targets: [{ x: 0, y: 3, enabled: { scale: [1, 1, 1, 1, 1, 0] } }],
        },
      },
    ],
  };
  expect(() => checkLinks(data, project)).toThrow(/targets/);
  const room = data.encounters[0];
  const marker = room.fight.targets![0];
  room.fight.goal = 'route';
  expect(() => checkLinks(data, project)).toThrow(/targets/);
  marker.enabled = 1;
  marker.round = 3;
  marker.grounded = true;
  checkLinks(data, project);
  room.kind = 'minigame';
  expect(() => checkLinks(data, project)).toThrow(/standalone/);
  room.kind = 'scenario';
  room.fight.goal = 'break';
  expect(() => checkLinks(data, project)).toThrow(/Grounded/);
  delete marker.grounded;
  checkLinks(data, project);
  for (const [file, order] of [
    ['stages/template.json', -1],
    ['stages/draft.jsonc', 0],
  ] as const) {
    const stage = { ...createStageDocument('Room'), order };
    expect(() => checkLinks(data, { ...project, stages: new Map([[file, stage]]) })).toThrow(
      /Unknown stage/
    );
  }
  data.campaign.nodes[0].after.push('a');
  expect(() => checkLinks(data, project)).toThrow(/unreachable/);
});
it('stops scripted gameplay on completion and shuts down on failure', async () => {
  const stopAgentPlay = vi.fn();
  const requestAgentPlay = vi.fn(async ({ command }: { command: string }) => ({
    ok: true,
    observation: {
      sceneState: {
        challenge: { id: 'gate', encounter: { won: command === 'act' ? true : null } },
      },
      players: [{ name: 'Rig' }],
    },
  }));
  const game = {
    startAgentPlay: vi.fn(),
    stopAgentPlay,
    requestAgentPlay,
  } as unknown as AntistaticProcessManager;
  const plan = {
    encounter: 'gate',
    players: ['Rig'],
    steps: [{ frames: 400, input: { jump: 1 } }],
  };
  expect(await rehearse('path', { ...plan, expect: 'won' }, game)).toMatchObject({
    ok: true,
    outcome: 'won',
  });
  expect(requestAgentPlay.mock.calls.filter(([r]) => r.command === 'act')).toHaveLength(1);
  const root = mkdtempSync(join(tmpdir(), 'encounter-'));
  const out = join(root, 'new evidence');
  try {
    const mismatch = await rehearse('path', { ...plan, expect: 'lost' }, game, false, out);
    expect(mismatch.ok).toBe(false);
    expect(game.startAgentPlay).toHaveBeenLastCalledWith(
      expect.objectContaining({
        transcript: join(out, 'transcript.ndjson'),
        scenarioDirectory: out,
      })
    );
    await expect(rehearse('path', plan, game, false, out)).rejects.toMatchObject({
      code: 'EEXIST',
    });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
  requestAgentPlay.mockRejectedValueOnce(Error('unavailable'));
  await expect(rehearse('path', plan, game)).rejects.toThrow(/unavailable/);
  expect(stopAgentPlay).toHaveBeenCalledTimes(3);
});

it('checks repair supplies, mirror powers and repeat waves across all difficulty cells', () => {
  const project: Project = {
    stages: new Map([['stages/room.json', createStageDocument('Room')]]),
    pairs: [
      { name: 'Scout' },
      { name: 'Guard' },
      { name: 'Unit', npc: true },
      { name: 'Kit', type: 2, category: 'actionable' },
      { name: 'Food', type: 2, category: 'consumable' },
      { name: 'Beam', type: 1, projectileKind: 'shot' },
    ].map((body) => ({
      body: { ...body, hurtbubbles: [] },
      file: body.name.toLowerCase() + '.json',
      animFile: body.name.toLowerCase() + '_anim.json',
      moves: Object.fromEntries(
        (body.name === 'Guard' ? ['idle'] : ['idle', 'sprint']).map((name) => [
          name,
          { keyframes: [] },
        ])
      ),
    })),
    problems: [],
  };
  const data: Adventure = {
    campaign: { title: 'chapter', help: 'help', nodes: [node('a')] },
    variants: {},
    abilities: { burst: { on: 'hit', actions: [{ type: 'move', name: 'sprint' }] } },
    encounters: [
      {
        id: 'a',
        title: 'title',
        stage: 'Room',
        goal: 'goal',
        fight: {
          goal: 'repair',
          label: 'repair',
          timeLimit: 300,
          repair: { radius: 40, ticks: 200 },
          ally: { name: 'Unit', x: 0, y: 0, health: 50 },
          player: { equip: 'Kit' },
        },
      },
    ],
  };
  const room = data.encounters[0];
  const check = () => checkLinks(data, project);
  check();
  room.fight.player!.equip = 'Food';
  expect(check).toThrow(/holdable/);
  room.fight.player!.equip = 'Kit';
  room.fight.repair!.ticks = { scale: [200, 200, 200, 200, 200, 301] };
  expect(check).toThrow(/longer/);
  room.fight = {
    goal: 'break',
    label: 'break',
    targets: [{ x: 1, y: 2, shot: 'Beam' }],
    waves: [{ npcs: [{ name: 'Unit', count: 1 }], repeat: true }],
  };
  check();
  room.fight.targets![0].shot = 'Food';
  expect(check).toThrow(/projectile/);
  room.fight.targets![0].shot = 'Beam';
  room.fight.waves!.push({
    enabled: { scale: [0, 0, 0, 0, 0, 1] },
    npcs: [{ name: 'Unit', count: 1 }],
  });
  expect(check).toThrow(/repeat/);
  room.fight = {
    goal: 'defeat',
    label: 'fight',
    fighters: [{ character: 'Mirror', level: 2, stocks: 1, marked: true, abilities: ['burst'] }],
  };
  expect(check).toThrow(/sprint for Guard/);
  data.abilities.burst.move = 'sprint';
  check();
});
