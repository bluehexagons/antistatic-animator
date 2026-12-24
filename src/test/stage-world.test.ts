/** World coordinates on scaled and symmetric stages, matching how the game loads them. */

import { describe, expect, it } from 'vitest';
import { evaluateStageAnimation } from '../stage/animation';
import { resolveBlastBounds } from '../stage/blast';
import { createStageDocument } from '../stage/document';
import type { StageCollision, StageDocument } from '../stage/types';
import { mirroredCollision, modelPositionToWorld, stagePointToWorld } from '../stage/view';

const floor = (change: Partial<StageCollision> = {}): StageCollision => ({
  id: 'floor',
  from: [20, -10],
  to: [60, -10],
  flags: ['top', 'blastZone'],
  ...change,
});
const stageWith = (collision: StageCollision[], change: Partial<StageDocument> = {}) => {
  const stage = createStageDocument('World');
  for (const key of ['Left', 'Top', 'Right', 'Bottom'] as const) delete stage[`blast${key}`];
  delete stage.symmetric;
  delete stage.pivot;
  Object.assign(stage, change);
  stage.scene.collision = collision;
  return stage;
};

describe('stage coordinates', () => {
  it('turns Y over on a stage authored with Y up', () => {
    const stage = stageWith([], { scaleX: 2, scaleY: -3 });
    expect(stagePointToWorld(stage, [10, 10])).toEqual([20, -30]);
    // Model positions ignore the stage scale.
    expect(modelPositionToWorld([10, 10, 5])).toEqual([10, -10, 5]);
  });

  it('plays a collision track in world units with a scaled segment', () => {
    const stage = stageWith([floor({ model: 'slab' })], { scaleX: 2, scaleY: -3 });
    // The slab rests 5 below the segment, which is at [40, 30] in the world.
    stage.scene.models = [{ id: 'slab', primitive: { type: 'box' }, position: [80, -35, 7] }];
    const preview = evaluateStageAnimation(
      stage,
      {
        id: 'move',
        tracks: [
          {
            target: { kind: 'collision', id: 'floor' },
            keyframes: [{ time: 0, position: [0, 0] }],
          },
        ],
      },
      0
    );
    expect(preview.collision.get('floor')).toEqual({ from: [0, 0], to: [80, 0] });
    expect(preview.models.get('slab')).toEqual([40, 5, 7]);
  });

  it('mirrors only segments that sit on one side of the pivot', () => {
    const stage = stageWith([], { symmetric: true, pivot: 10 });
    expect(mirroredCollision(stage, floor({ to: [60, -30] }))).toEqual({
      from: [-40, -30],
      to: [0, -10],
    });
    expect(mirroredCollision(stage, floor({ from: [0, 0] }))).toBeUndefined();
    expect(mirroredCollision(stage, floor({ flags: ['top', 'asymmetric'] }))).toBeUndefined();
    delete stage.symmetric;
    expect(mirroredCollision(stage, floor())).toBeUndefined();
    expect(mirroredCollision(stage, floor({ flags: ['top', 'symmetric'] }))).toBeDefined();
  });
});

describe('resolveBlastBounds', () => {
  it('derives bounds from blastZone collision', () => {
    expect(resolveBlastBounds(stageWith([floor()]))).toEqual({
      left: -570,
      top: -740,
      right: 650,
      bottom: 415,
    });
    expect(resolveBlastBounds(stageWith([floor({ flags: ['top'] })]))).toBeNull();
  });

  it('widens authored bounds that leave too little room, and keeps wider ones', () => {
    const stage = stageWith([floor()], {
      blastLeft: -900,
      blastTop: -100,
      blastRight: 100,
      blastBottom: 900,
    });
    expect(resolveBlastBounds(stage)).toEqual({ left: -900, top: -740, right: 650, bottom: 900 });
    stage.scene.collision![0].flags = ['top'];
    expect(resolveBlastBounds(stage)).toEqual({ left: -900, top: -100, right: 100, bottom: 900 });
  });

  it('counts the mirrored side and the stage scale', () => {
    const stage = stageWith([floor()], { symmetric: true, pivot: 0, scaleX: 2, scaleY: -3 });
    expect(resolveBlastBounds(stage)).toEqual({ left: -710, top: -700, right: 710, bottom: 455 });
  });
});
