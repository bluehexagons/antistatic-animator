import type { LevelPiece } from './data';

export const landingY = (p: LevelPiece, x: number) =>
  p.y - ((p.rise ?? 0) * (x - p.left)) / (p.right - p.left);

// Local collision outline, clockwise from the left lip. Dimensions follow
// the Mill collections in the game's modular level authoring guide.
export function outline(p: LevelPiece) {
  const w = p.right - p.left;
  const rise = p.rise ?? 0;
  const points = [
    [0, 0],
    [w, 0 - rise],
  ];
  if (p.kind === 'scaffold') {
    const h = p.height ?? 240;
    const inset = (w * 26) / 96;
    points.push([w, h - 32], [w - inset, h], [inset, h], [0, h - 32]);
  } else if (p.kind === 'girder' || p.kind === 'pier') {
    const length = Math.hypot(w, rise);
    if (!length) return points;
    const depth = p.kind === 'girder' ? 33 : 58;
    const inset = (p.kind === 'girder' ? 32 : 43) * Math.min(1, length / 162);
    const foot = (s: number) => [(s * w + rise * depth) / length, (w * depth - rise * s) / length];
    points.push(foot(length - inset), foot(inset));
  }
  return points;
}

export function checkPieces(pieces: LevelPiece[], fail: (why: string) => void) {
  if (!pieces.some((p) => p.kind === 'girder' || p.kind === 'pier')) fail('Add a solid landing');
  const extents = pieces.map((p) => {
    const { kind, left, right, y, travel, rise, height } = p;
    const width = right - left;
    if (width < 60 || (travel && width > 180)) fail('Check platform width');
    if ((kind === 'lift') !== !!travel || (travel && !travel.x && !travel.y))
      fail('Only lifts require travel');
    if ((kind === 'scaffold') !== (height !== undefined) || (kind === 'scaffold' && width > 168))
      fail('Scaffolds need a height and a width of at most 168');
    if (
      rise !== undefined &&
      (kind === 'lift' || kind === 'scaffold' || Math.abs(rise) > width / (kind === 'walk' ? 2 : 4))
    )
      fail('Invalid rise');
    const x0 = left + Math.min(0, travel?.x ?? 0);
    const x1 = right + Math.max(0, travel?.x ?? 0);
    const y0 = y + Math.min(0, travel?.y ?? 0, -(rise ?? 0));
    const depth = height ?? (kind === 'pier' ? 58 : kind === 'girder' ? 33 : 0);
    const y1 = y + Math.max(0, travel?.y ?? 0, -(rise ?? 0)) + depth;
    if (x0 < -1000 || x1 > 1000 || y0 < -700 || y1 > 600) fail('Level piece outside bounds');
    return { p, x0, x1, y0, y1 };
  });
  const meets = (l: LevelPiece, r: LevelPiece) => l.right === r.left && l.y - (l.rise ?? 0) === r.y;
  extents.forEach((a, i) => {
    for (const b of extents.slice(0, i)) {
      if (a.p.kind === 'walk' && b.p.kind === 'walk' && (meets(a.p, b.p) || meets(b.p, a.p)))
        continue;
      if (a.x1 >= b.x0 && b.x1 >= a.x0 && a.y1 >= b.y0 && b.y1 >= a.y0)
        fail('Overlapping level pieces');
    }
  });
}
