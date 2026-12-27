import { scaled, type Fight, type Point } from './data';

type Segment = { a: readonly number[]; b: readonly number[] };
// Geometric hints only. Agent-play checks actual jumps and projectile behavior.
export function courseHints(f: Fight, index: number, ground: Segment[], fighter?: string) {
  const point = (p: Point) => [scaled(p.x, index), scaled(p.y, index)];
  const entrances = (f.entrances ?? (f.player?.at ? [f.player.at] : [])).map(point);
  // In shot puzzles with a wave and no equipped weapon the shooter is an NPC.
  // Auto-spawned actors have no fixed opening sight line to check.
  const origins =
    f.waves?.length && !f.player?.equip
      ? f.waves
          .filter((w) => scaled(w.enabled ?? 1, index))
          .flatMap((w) =>
            w.npcs.flatMap((n) =>
              n.at && scaled(n.enabled ?? 1, index) && scaled(n.count, index) ? [point(n.at)] : []
            )
          )
      : entrances;
  const issues: string[] = [];
  entrances.forEach(([x, y], i) => {
    for (let j = 0; j < i; j++)
      if (Math.hypot(x - entrances[j][0], y - entrances[j][1]) < 30)
        issues.push('P' + (j + 1) + ' and P' + (i + 1) + ' start close enough to overlap.');
  });
  const bounds = ground.flatMap((g) => [g.a, g.b]);
  const crosses = ([x, y]: number[], [u, v]: number[], { a, b }: Segment) => {
    const dx = u - x,
      dy = v - y,
      ex = b[0] - a[0],
      ey = b[1] - a[1];
    const d = dx * ey - dy * ex;
    if (!d) return false;
    const t = ((a[0] - x) * ey - (a[1] - y) * ex) / d;
    const s = ((a[0] - x) * dy - (a[1] - y) * dx) / d;
    return t > 0 && t < 1 && s >= 0 && s <= 1;
  };
  f.targets?.forEach((target, i) => {
    if (
      !scaled(target.enabled ?? 1, index) ||
      (fighter && target.fighter && target.fighter !== fighter)
    )
      return;
    const [x, y] = point(target);
    const label = 'Marker ' + (i + 1);
    const glide =
      target.glide && scaled(target.glide.enabled ?? 1, index) ? target.glide : undefined;
    const ends = [
      [x, y],
      [x + scaled(glide?.x ?? 0, index), y + scaled(glide?.y ?? 0, index)],
    ];
    if (
      bounds.length &&
      ends.every(
        ([u, v]) =>
          u < Math.min(...bounds.map((p) => p[0])) - 180 ||
          u > Math.max(...bounds.map((p) => p[0])) + 180 ||
          v < Math.min(...bounds.map((p) => p[1])) - 300 ||
          v > Math.max(...bounds.map((p) => p[1])) + 120
      )
    )
      issues.push(label + ' lies far outside the stage. Check reach with the selected fighter.');
    if (
      target.grounded &&
      ground.length &&
      !ground.some(({ a, b }) => {
        if (a[0] === b[0]) return false;
        const t = Math.max(0, Math.min(1, (x - a[0]) / (b[0] - a[0])));
        return (
          Math.abs(a[0] + t * (b[0] - a[0]) - x) <= 34 &&
          Math.abs(a[1] + t * (b[1] - a[1]) - y) <= 8
        );
      })
    )
      issues.push(label + ' starts off a walkable surface.');
    if (
      (target.shot || (f.goal === 'break' && f.player?.equip)) &&
      origins.length &&
      origins.every(([u, v]) => ground.some((g) => crosses([u, v - 32], [x, y], g)))
    )
      issues.push(label + ' has stage geometry across every direct opening shot.');
  });
  return issues;
}
