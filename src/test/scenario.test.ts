import { describe, it, expect } from 'vitest';
import {
  metrics,
  assertions,
  differences,
  validateScenario,
  type Run,
  type Sample,
} from '../runtime/scenario';
const scenario = {
  fighter: 'A',
  opponent: 'B',
  stage: 'Lab',
  frames: 2,
  setup: { entity: 'A', damage: 10 },
};
const run: Run = {
  scenario,
  images: {},
  samples: [0, 1].map((i) => ({
    frame: 100 + i,
    entities: [
      { name: 'A', player: 0 },
      { name: 'B', player: 1, damage: i ? 14 : 10 },
      ...(i ? [{ name: 'Shot', player: -1 }] : []),
    ],
    hits: i ? [{ owner: 0 }] : [],
  })) as Sample[],
};
describe('Training evidence', () => {
  it('distinguishes target damage, active hits and new spawns', () => {
    const result = metrics(run);
    expect(result).toEqual({ firstHit: 2, active: [2], damage: 4, spawned: ['Shot'] });
    expect(assertions({ ...run, scenario: { ...scenario, expect: result } })).toEqual([]);
    expect(assertions({ ...run, scenario: { ...scenario, expect: { firstHit: 1 } } })).toEqual([
      { key: 'firstHit', expected: 1, actual: 2 },
    ]);
  });
  it('reports the first differing sample and rejects incomplete results', () => {
    const copy = structuredClone(run);
    copy.samples[1].entities[0].x = 10;
    expect(differences(run, copy)).toEqual([{ frame: 2, changes: ['entities'] }]);
    copy.samples[0].truncated = true;
    expect(() => metrics(copy)).toThrow(/limits/);
  });
  it('bounds captures, test length and assertion names', () => {
    expect(() => validateScenario({ ...scenario, frames: 301 })).toThrow();
    expect(() => validateScenario({ ...scenario, captures: [3] })).toThrow();
    expect(() =>
      validateScenario({ ...scenario, expect: { typo: true } } as typeof scenario)
    ).toThrow();
  });
});
