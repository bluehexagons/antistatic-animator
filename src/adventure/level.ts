import type { LevelPiece } from './data';

export const landingY = (p: LevelPiece, x: number) =>
  p.y - ((p.rise ?? 0) * (x - p.left)) / (p.right - p.left);

// The map works in piece-local coordinates. Author one profile facing
// right, then mirror the room, including the two 30-unit slopes.
const spine = 56;
const thickness = 36;

// Local collision outline, starting with the upper walking surface. Dimensions follow
// the Mill collections in the game's modular level authoring guide.
export function outline(p: LevelPiece) {
  const w = p.right - p.left;
  if (p.kind === 'bay') {
    const depth = p.height ?? 240;
    const head = p.roof ?? spine;
    const profile = [
      [0, 0],
      [head, 0],
    ];
    if (p.roof) profile.push([head - 30, thickness], [spine, thickness]);
    profile.push([spine, depth], [w, depth], [w - 30, depth + thickness], [0, depth + thickness]);
    return p.wall === 'right' ? profile.map(([x, y]) => [w - x, y]) : profile;
  }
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

export function surfaces(p: LevelPiece, points = outline(p)) {
  const top = points.slice(0, 2);
  return p.kind === 'bay' ? [top, points.slice(-4, -2)] : [top];
}

export function supports(p: LevelPiece, x: number, y: number, grounded: boolean) {
  if (p.kind === 'lift' || x < p.left || x > p.right) return false;
  if (p.kind !== 'bay') return grounded ? !p.rise && y === p.y : y < landingY(p, x);
  const [head, floor] = surfaces(p);
  const contains = ([[a], [b]]: number[][]) =>
    x - p.left >= Math.min(a, b) && x - p.left <= Math.max(a, b);
  const on = (line: number[][]) => (grounded ? y === p.y + line[0][1] : y < p.y + line[0][1]);
  if (contains(head)) {
    if (on(head)) return true;
    if (y - p.y < thickness + 48) return false;
  }
  return contains(floor) && on(floor);
}

function extents(p: LevelPiece) {
  const { left, right, y, travel, rise = 0, height } = p;
  if (p.kind === 'bay') {
    const closed = p.wall === 'right' ? right : left;
    const inside = (width: number) => (p.wall === 'right' ? right - width : left + width);
    const span = (width: number) => ({
      x0: Math.min(closed, inside(width)),
      x1: Math.max(closed, inside(width)),
    });
    const base = y + (height ?? 240);
    return [
      { ...span(spine), y0: y, y1: base + thickness },
      { ...span(p.roof ?? spine), y0: y, y1: y + thickness },
      { x0: left, x1: right, y0: base, y1: base + thickness },
    ];
  }
  const depth = height ?? (p.kind === 'pier' ? 58 : p.kind === 'girder' ? 33 : 0);
  return [
    {
      x0: left + Math.min(0, travel?.x ?? 0),
      x1: right + Math.max(0, travel?.x ?? 0),
      y0: y + Math.min(0, travel?.y ?? 0, -rise),
      y1: y + Math.max(0, travel?.y ?? 0, -rise) + depth,
    },
  ];
}

function connects(walk: LevelPiece, other: LevelPiece, x: number) {
  if (walk.kind !== 'walk' || other.kind === 'lift') return false;
  const y = landingY(walk, x);
  if (other.kind !== 'bay') return landingY(other, x) === y;
  const [head, base] = surfaces(other);
  const hits = ([a, b]: number[]) => other.left + a === x && other.y + b === y;
  if (head.some(hits) || hits(base[1])) return true;
  return (
    other.left + base[0][0] === x &&
    y > other.y + (other.roof ? thickness : 0) &&
    y < other.y + base[0][1]
  );
}

export function checkPieces(pieces: LevelPiece[], fail: (why: string) => void) {
  if (!pieces.some((p) => ['bay', 'girder', 'pier'].includes(p.kind))) fail('Add a solid landing');
  const boxes = pieces.map(extents);
  pieces.forEach((p, i) => {
    const { kind, left, right, travel, rise, height } = p;
    const width = right - left;
    if (width < 60 || (travel && width > 180)) fail('Check platform width');
    if ((kind === 'lift') !== !!travel || (travel && !travel.x && !travel.y))
      fail('Only lifts require travel');
    if (kind === 'bay') {
      if (!height || height < 144 || !p.wall || width < 164 || (p.roof ?? 0) > width)
        fail(
          'Bay needs a wall, height of at least 144, width of at least 164 and roof within its width'
        );
    } else {
      if (p.wall || p.roof !== undefined) fail('Only bays take walls or roofs');
      if ((kind === 'scaffold') !== (height !== undefined) || (kind === 'scaffold' && width > 168))
        fail('Scaffolds need a height and a width of at most 168');
    }
    if (p.decking && kind !== 'walk') fail('Only walks take decking');
    if (
      rise !== undefined &&
      (kind === 'lift' ||
        kind === 'scaffold' ||
        kind === 'bay' ||
        Math.abs(rise) > width / (kind === 'walk' ? 2 : 4))
    )
      fail('Invalid rise');
    for (const a of boxes[i]) {
      if (a.x0 < -1000 || a.x1 > 1000 || a.y0 < -700 || a.y1 > 600)
        fail('Level piece outside bounds');
      boxes.slice(0, i).forEach((parts, j) => {
        for (const b of parts) {
          const x = Math.max(a.x0, b.x0);
          const end = Math.min(a.x1, b.x1);
          if (x > end || a.y0 > b.y1 || a.y1 < b.y0) continue;
          if (x === end && (connects(p, pieces[j], x) || connects(pieces[j], p, x))) continue;
          fail('Overlapping level pieces');
        }
      });
    }
  });
}
