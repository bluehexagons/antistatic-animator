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
  data.encounters[0].fight.targets![0].enabled = 1;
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
  requestAgentPlay.mockRejectedValueOnce(Error('unavailable'));
  await expect(rehearse('path', plan, game)).rejects.toThrow(/unavailable/);
  expect(stopAgentPlay).toHaveBeenCalledTimes(2);
});
