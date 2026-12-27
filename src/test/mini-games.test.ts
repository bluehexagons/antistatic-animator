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
