import type { Animation, EntityData, Hitbubble } from '../types';
import { HandlerFields, HitbubbleHandlers } from '../schema';
import { hitbubblesForKeyframe, resolveHitbubble } from '../../app/stage/stage-utils';
import { interpolatedPose, previousPose } from './interpolate';
import { radiusScales } from '../rendering/character-info';

export interface FrameEvent {
  field: string;
  value: string;
  keyframe: number;
  hit?: number;
}

/** Authored callbacks, including conditional and contact handlers on individual hitbubbles. */
export function moveEvents(animation: Animation): FrameEvent[] {
  const events: FrameEvent[] = [];
  const scan = (fields: Record<string, unknown>, keyframe: number) => {
    for (const field of HandlerFields) {
      const value = fields[field];
      if (typeof value === 'string' && value) events.push({ field, value, keyframe });
    }
    if (Array.isArray(fields.hitbubbles))
      fields.hitbubbles.forEach((bubble, hit) => {
        for (const field of HitbubbleHandlers) {
          const value = bubble?.[field];
          if (typeof value === 'string' && value) events.push({ field, value, keyframe, hit });
        }
      });
  };
  scan(animation, -1);
  animation.keyframes.forEach(scan);
  return events;
}

export const hitActive = (hb: Hitbubble, duration: number, tick: number) =>
  tick >= (hb.start ?? 0) && tick < (hb.end || duration) && tick < duration;

/** One-based playable frames, inclusive. Keyframe indices and ticks are zero-based. */
export function frameData(animation: Animation) {
  const hits: {
    first: number;
    last: number;
    keyframe: number;
    tick: number;
    hit: number;
    damage?: number;
    condition?: string;
  }[] = [];
  let duration = 0;
  for (let keyframe = 0; keyframe < animation.keyframes.length - 1; keyframe++) {
    const length = animation.keyframes[keyframe].duration;
    hitbubblesForKeyframe(animation, keyframe).forEach((hb, hit) => {
      const tick = Math.max(0, Math.ceil(hb.start ?? 0));
      const end = Math.min(length, Math.ceil(hb.end || length));
      if (tick < end)
        hits.push({
          first: duration + tick + 1,
          last: duration + end,
          keyframe,
          tick,
          hit,
          damage: hb.damage,
          condition: typeof hb.if === 'string' ? hb.if : undefined,
        });
    });
    duration += length;
  }
  hits.sort((a, b) => a.first - b.first || a.hit - b.hit);
  const windows: { first: number; last: number }[] = [];
  for (const { first, last } of hits) {
    const previous = windows.at(-1);
    if (previous && first <= previous.last + 1) previous.last = Math.max(last, previous.last);
    else windows.push({ first, last });
  }
  const iasa = typeof animation.iasa === 'number' ? animation.iasa : 0;
  const tail = iasa < 0 ? duration + iasa : iasa;
  return {
    duration,
    interruptibleFrom: tail > 0 ? Math.max(1, duration - tail + 1) : null,
    windup: hits.length ? hits[0].first - 1 : null,
    recovery: windows.length ? duration - windows.at(-1)!.last : null,
    windows,
    hits,
  };
}

export function sampleFrame(character: EntityData, animation: Animation, frame: number) {
  let tick = frame - 1;
  if (Number.isSafeInteger(frame) && frame > 0) {
    for (let keyframe = 0; keyframe < animation.keyframes.length - 1; keyframe++) {
      const { duration } = animation.keyframes[keyframe];
      if (tick >= duration) {
        tick -= duration;
        continue;
      }
      const pose = interpolatedPose(animation, keyframe, tick);
      const prior = previousPose(animation, keyframe, tick);
      const scales = radiusScales(character);
      const hits = hitbubblesForKeyframe(animation, keyframe).flatMap((hb, hit) =>
        hitActive(hb, duration, tick)
          ? [
              {
                hit,
                data: hb,
                ...resolveHitbubble(hb, character, pose, prior, keyframe, tick),
                radius: (hb.radius ?? 0) * scales.hit,
              },
            ]
          : []
      );
      return { frame, keyframe, tick, pose, scales, hits };
    }
  }
  throw new Error('Frame must be a playable frame from 1 to ' + frameData(animation).duration);
}
