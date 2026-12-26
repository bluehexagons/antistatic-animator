import { expect, it } from 'vitest';
import { groundFrames } from '../runtime/ground';
import { templateMoves } from '../animator/operations/clone-pair';
import { parseAnimationDocument } from '../animator/parsing';

const body = {
  name: 'Fixture',
  skeletonScale: 2,
  bubbleScale: 3,
  hurtbubbles: [{ name: 'foot', i1: 0, i2: 1, z: 1, ik: 1 }],
};
const pose = [1, 2, 3, 1, 5, 7, 3, 1];
const animation = {
  keyframes: [
    { duration: 1, hurtbubbles: pose, hitbubbles: [{ x: 3, y: 5, follow: 'foot2', radius: 4 }] },
    { duration: 1, hurtbubbles: true as const },
  ],
};
it('converts posed limbs and followed hits to engine space and back without mutating the rig', () => {
  const before = structuredClone(animation);
  const frames = groundFrames(
    { body, animation, slope: 0, edge: 4, face: -1 },
    {
      solveCharacterIK(entity) {
        expect(entity).toMatchObject({
          face: -1,
          platform: { x2: 8 },
          hurtbubbles: [{ from: [-2, -4], to: [-10, -14], radius: 9, ik: 1 }],
        });
        return 'solved';
      },
      resolveIKHitbubble(_, solved, x, y, follow) {
        expect([solved, x, y, follow]).toEqual(['solved', 3, -5, -1]);
        return [-14, -16];
      },
    }
  );
  expect(frames[0].bones).toEqual([[-1, 2, -5, 7, 4.5]]);
  expect(frames[0].hits[0].slice(0, 2)).toEqual([-7, 8]);
  expect(animation).toEqual(before);
});
it('fills missing template destinations while keeping existing authored moves', () => {
  const generated = templateMoves(body, JSON.stringify({ jab: animation }));
  expect(generated.missing).toEqual(['idle']);
  const data = parseAnimationDocument(generated.moves);
  expect(data.idle.keyframes[0].hurtbubbles).toEqual(pose);
  expect(data.jab).toEqual(animation);
});
