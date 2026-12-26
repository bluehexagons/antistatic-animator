import type { Animation, EntityData } from '../animator/types';
import { frameData, sampleFrame } from '../animator/operations/frame-data';
import { hbmap } from '../animator/rendering/bubble-finder';

export type Support = { face: number; slope: number; edge: number };
export type GroundRequest = Support & { body: EntityData; animation: Animation };
export type GroundFrame = { bones: number[][]; hits: number[][] };
type Solver = {
  solveCharacterIK(entity: unknown): unknown;
  resolveIKHitbubble(
    entity: unknown,
    pose: unknown,
    x: number,
    y: number,
    follow: number
  ): number[];
};

/** Convert a sampled authoring pose to world coordinates for the selected game's solver.
 * Return a separate overlay in editor units. No solved coordinates go into the file. */
export function groundFrames(
  { body, animation, face, slope, edge }: GroundRequest,
  solver: Solver
): GroundFrame[] {
  const count = frameData(animation).duration;
  if (
    !Number.isSafeInteger(count) ||
    count < 1 ||
    count > 3000 ||
    count * body.hurtbubbles.length > 90000
  )
    throw new Error('Move exceeds ground preview limits');
  const scale = Number(body.skeletonScale) || 1;
  const bubbleScale = Number(body.bubbleScale) || 1;
  const names = hbmap(body.hurtbubbles);
  const rise = Math.tan((slope * Math.PI) / 180);
  const platform = {
    top: true,
    collisionEnabled: true,
    x: -250,
    x2: edge * scale,
    y: 250 * rise,
    y2: -edge * scale * rise,
  };
  return Array.from({ length: count }, (_, index) => {
    const { pose, hits } = sampleFrame(body, animation, index + 1);
    if (!pose) throw new Error('A complete pose is required');
    const point = (i: number) => [face * pose[4 * i] * scale, -pose[4 * i + 1] * scale];
    const hurtbubbles = body.hurtbubbles.map(({ i1, i2, ik }) => ({
      i1,
      i2,
      ik: ik ?? -1,
      from: point(i1),
      to: point(i2),
      radius: pose[4 * i1 + 2] * bubbleScale,
    }));
    const entity = {
      x: 0,
      y: 0,
      face,
      airborne: false,
      platform,
      activeAnimation: animation,
      bubbleScale,
      skeletonScale: scale,
      hurtbubbles,
    };
    const solved = solver.solveCharacterIK(entity);
    return {
      bones: hurtbubbles.map(({ from, to, radius }) => [
        from[0] / scale,
        -from[1] / scale,
        to[0] / scale,
        -to[1] / scale,
        radius / scale,
      ]),
      hits: hits.map(({ data, radius }) => {
        const follow = typeof data.follow === 'string' ? (names.get(data.follow) ?? 0) : 0;
        const [x, y] = solver.resolveIKHitbubble(
          entity,
          solved,
          data.x ?? 0,
          -(data.y ?? 0),
          follow
        );
        return [x / scale, -y / scale, radius];
      }),
    };
  });
}
