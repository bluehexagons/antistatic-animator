/** Game coordinates have Y down. Samples count from the first step after setup. */
export interface Scenario {
  fighter: string;
  opponent: string;
  stage: string;
  frames: number;
  setup: {
    entity: string;
    move?: string;
    equip?: string;
    face?: number;
    height?: number;
    hold?: boolean;
    speed?: number;
    distance?: number;
    damage?: number;
    x?: number;
    floor?: number;
  };
  geometry?: boolean;
  captures?: number[];
  expect?: { damage?: number; firstHit?: number | null; active?: number[]; spawned?: string[] };
}
export interface Sample {
  frame: number;
  truncated: boolean;
  entities: {
    name: string;
    player: number;
    move: string;
    keyframe: number;
    tick: number;
    x: number;
    y: number;
    dx: number;
    dy: number;
    airborne: boolean;
    face: number;
    damage: number;
    heldItem: string | null;
    pose: number[][];
  }[];
  platforms?: {
    index: number;
    x: number;
    y: number;
    x2: number;
    y2: number;
    top: boolean;
    hazardous: boolean;
  }[];
  platformsTruncated?: boolean;
  hits: {
    owner: number;
    x: number;
    y: number;
    x2: number;
    y2: number;
    radius: number;
    damage: number;
  }[];
}
export interface Run {
  scenario: Scenario;
  samples: Sample[];
  images: Record<number, string>;
}
export function validateScenario(s: Scenario) {
  if (
    !s?.setup ||
    ![s.fighter, s.opponent, s.stage, s.setup.entity].every(
      (v) => typeof v === 'string' && v.trim().length && v.length <= 128
    )
  )
    throw new Error('Choose a fighter, opponent, stage and entity');
  if (s.geometry !== undefined && typeof s.geometry !== 'boolean')
    throw new Error('Expected a geometry toggle');
  const bounds = {
    floor: [0, 4095],
    x: [-10000, 10000],
    height: [0, 1000],
    speed: [-100, 100],
    distance: [-1000, 1000],
    damage: [0, 1000],
  };
  for (const [key, v] of Object.entries(s.setup)) {
    if (v === undefined) continue;
    if (Object.hasOwn(bounds, key)) {
      const [lo, hi] = bounds[key as keyof typeof bounds];
      if (
        typeof v === 'number' &&
        Number.isFinite(v) &&
        v >= lo &&
        v <= hi &&
        (key !== 'floor' || Number.isInteger(v))
      )
        continue;
    } else if (
      ['entity', 'move', 'equip'].includes(key) &&
      typeof v === 'string' &&
      v.trim() &&
      v.length <= 128
    )
      continue;
    else if (key === 'face' && (v === 1 || v === -1)) continue;
    else if (key === 'hold' && typeof v === 'boolean') continue;
    throw new Error('Invalid setup field ' + key);
  }
  if (!Number.isInteger(s.frames) || s.frames < 1 || s.frames > 300)
    throw new Error('Choose 1–300 frames');
  const validFrame = (n: number) => Number.isInteger(n) && n >= 1 && n <= s.frames;
  if (
    s.captures !== undefined &&
    (!Array.isArray(s.captures) || s.captures.length > 12 || !s.captures.every(validFrame))
  )
    throw new Error('Choose up to 12 capture frames inside the run');
  if (
    s.expect !== undefined &&
    (!s.expect ||
      typeof s.expect !== 'object' ||
      Array.isArray(s.expect) ||
      Object.keys(s.expect).some((k) => !['damage', 'firstHit', 'active', 'spawned'].includes(k)))
  )
    throw new Error('Expected damage, firstHit, active or spawned assertions');
  if (s.expect) {
    const { damage, firstHit, active, spawned } = s.expect;
    if (
      (damage !== undefined && !Number.isFinite(damage)) ||
      (firstHit != null && !validFrame(firstHit)) ||
      (active !== undefined && (!Array.isArray(active) || !active.every(validFrame))) ||
      (spawned !== undefined &&
        (!Array.isArray(spawned) || !spawned.every((n) => typeof n === 'string')))
    )
      throw new Error('Invalid assertion values or frame outside the run');
  }
  if (
    Object.keys(s).some(
      (k) =>
        ![
          'fighter',
          'opponent',
          'stage',
          'frames',
          'setup',
          'geometry',
          'captures',
          'expect',
        ].includes(k)
    )
  )
    throw new Error('Unknown scenario field');
}
export function metrics(run: Run) {
  const active: number[] = [];
  const spawned = new Set<string>();
  let firstHit: number | null = null;
  let damage = 0;
  run.samples.forEach(({ entities, hits, truncated }, i) => {
    if (truncated) throw new Error('Sample exceeds game inspection limits');
    const target = entities.find((e) => e.player === 1);
    if (!target) throw new Error('Opponent unavailable at frame ' + (i + 1));
    damage = target.damage - (run.scenario.setup.damage ?? 0);
    if (damage > 0) firstHit ??= i + 1;
    const { fighter, setup } = run.scenario;
    if (
      hits.some(({ owner }) => {
        const actor = entities[owner];
        return (
          actor?.name === setup.entity &&
          (setup.entity === fighter ? actor.player === 0 : actor.player < 0)
        );
      })
    )
      active.push(i + 1);
    for (const e of entities)
      if (e.player < 0 && e.name !== run.scenario.setup.entity) spawned.add(e.name);
  });
  return { damage, firstHit, active, spawned: [...spawned] };
}
export function assertions(run: Run) {
  const observed = metrics(run);
  return Object.entries(run.scenario.expect ?? {}).flatMap(([key, expected]) => {
    const actual = observed[key as keyof typeof observed];
    return JSON.stringify(actual) === JSON.stringify(expected) ? [] : [{ key, expected, actual }];
  });
}
export function differences(a: Run, b: Run) {
  if (a.samples.length !== b.samples.length) throw new Error('Compare runs of equal length');
  return a.samples.flatMap((sample, i) => {
    const other = b.samples[i];
    const changes = (['entities', 'hits', 'platforms', 'platformsTruncated'] as const).filter(
      (key) => JSON.stringify(sample[key]) !== JSON.stringify(other[key])
    );
    return changes.length ? [{ frame: i + 1, changes }] : [];
  });
}
