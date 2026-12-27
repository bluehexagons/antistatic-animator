import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { catalog } from './catalog';
import { rehearse } from './play';
import { validateRehearsal, type Rehearsal } from './route';

type Plan = Rehearsal & {
  fighters?: string[];
  offsets?: number[];
  routes?: Record<string, NonNullable<Rehearsal['steps']>>;
};

// Vary the wait before the first input, keeping the route itself intact.
export function shifted(steps: NonNullable<Rehearsal['steps']>, offset: number) {
  if (!offset) return steps;
  let wait = offset,
    opening = 0;
  for (const step of steps) {
    if (step.input !== undefined || step.controllers !== undefined) break;
    wait += step.frames;
    opening++;
  }
  if (wait < 0) throw Error('Negative timing offset exceeds the opening wait');
  const prefix = [];
  for (; wait > 0; wait -= 3600) prefix.push({ frames: Math.min(3600, wait) });
  return [...prefix, ...steps.slice(opening)];
}

export async function matrix(
  root: string,
  plan: Plan,
  compile = true,
  output?: string,
  roster = catalog(root).fighter,
  play = rehearse
) {
  const { fighters = roster, offsets = [0], routes = {}, steps = [] } = plan;
  if (
    !roster?.length ||
    !Array.isArray(fighters) ||
    !fighters.length ||
    fighters.some((f) => !roster.includes(f)) ||
    new Set(fighters).size !== fighters.length
  )
    throw Error('Choose fighters from the game roster');
  if (
    !Array.isArray(offsets) ||
    !offsets.length ||
    offsets.length > 15 ||
    offsets.some((n) => !Number.isInteger(n) || Math.abs(n) > 300) ||
    new Set(offsets).size !== offsets.length
  )
    throw Error('Choose up to 15 different offsets within five seconds');
  if (
    (plan.players !== undefined && (!Array.isArray(plan.players) || plan.players.length > 1)) ||
    !routes ||
    typeof routes !== 'object' ||
    Array.isArray(routes) ||
    Object.keys(routes).some((name) => !roster.includes(name))
  )
    throw Error('Use solo routes keyed by fighter');
  // Check original inputs before shifting, then validate the entire batch
  // before creating an evidence directory or starting the first process.
  const base = {
    encounter: plan.encounter,
    difficulty: plan.difficulty,
    expect: plan.expect ?? 'won',
    capture: plan.capture,
    players: [fighters[0]],
  };
  validateRehearsal({ ...base, steps });
  for (const route of Object.values(routes)) validateRehearsal({ ...base, steps: route });
  const runs = fighters.map((fighter) => ({
    fighter,
    attempts: offsets.map((offset) => {
      const run = {
        ...base,
        players: [fighter],
        capture: !!output && !!plan.capture,
        steps: shifted(Object.hasOwn(routes, fighter) ? routes[fighter] : steps, offset),
      };
      validateRehearsal(run);
      return { offset, run };
    }),
  }));
  if (output) mkdirSync(output, { mode: 0o700 });
  const rows = [];
  for (const { fighter, attempts } of runs) {
    const results = [];
    for (const { run, offset } of attempts) {
      const folder = output ? join(output, 'run-' + rows.length + '-' + results.length) : undefined;
      const result = await play(root, run, undefined, compile, folder);
      compile = false;
      const { done, total, frames, sport, course } = result.progress.encounter;
      results.push({
        offset,
        ok: result.ok,
        outcome: result.outcome,
        done,
        total,
        frames,
        sport,
        course,
      });
      if (folder) writeFileSync(join(folder, 'route.json'), JSON.stringify(run, null, 2));
    }
    const times = results.flatMap((r) =>
      r.outcome === 'won' && r.frames !== undefined ? [r.frames] : []
    );
    const mean = times.reduce((a, b) => a + b, 0) / times.length;
    rows.push({
      fighter,
      clears: results.filter((r) => r.outcome === 'won').length,
      attempts: results.length,
      timing: times.length
        ? {
            min: Math.min(...times),
            max: Math.max(...times),
            mean,
            variance: times.reduce((sum, t) => sum + (t - mean) ** 2, 0) / times.length,
          }
        : null,
      results,
    });
  }
  const report = {
    ok: rows.every((r) => r.results.every((a) => a.ok)),
    encounter: plan.encounter,
    difficulty: plan.difficulty ?? 'normal',
    rows,
  };
  if (output) writeFileSync(join(output, 'matrix.json'), JSON.stringify(report, null, 2));
  return report;
}
