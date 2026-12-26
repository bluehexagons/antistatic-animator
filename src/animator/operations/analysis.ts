import type { Animation, EntityData } from '../types';
import { frameData, moveEvents, sampleFrame } from './frame-data';
import { resolvedPose } from './interpolate';
import { HurtbubbleStates } from '../schema';

export interface Marker {
  kind: string;
  label: string;
  first: number;
  last: number;
}

export function analyze(body: EntityData, animation: Animation) {
  const timing = frameData(animation);
  const markers: Marker[] = timing.hits.map((h) => ({
    kind: 'Hit',
    first: h.first,
    last: h.last,
    label: (h.damage ?? 0) + ' dmg' + (h.condition ? ' if ' + h.condition : ''),
  }));
  if (timing.interruptibleFrom)
    markers.push({
      kind: 'Cancel',
      label: 'Interruptible',
      first: timing.interruptibleFrom,
      last: timing.duration,
    });
  // The game's defense bounds are zero-based and inclusive. A negative
  // bound is open, and an explicit always-on flag takes precedence.
  const window = (kind: string, label: string, first: number, last: number) => {
    first = Math.max(1, Math.ceil(first));
    last = Math.min(timing.duration, Math.floor(last));
    if (first <= last) markers.push({ kind, label, first, last });
  };
  for (const [flag, prefix, label] of [
    ['itan', 'itan', 'intangible'],
    ['invin', 'invin', 'invincible'],
    ['armored', 'armor', 'armored'],
  ]) {
    const from = Number(animation[prefix + 'Start'] ?? -1);
    const to = Number(animation[prefix + 'End'] ?? -1);
    if (animation[flag]) window('Defense', label, 1, timing.duration);
    else if (from >= 0 || to >= 0)
      window('Defense', label, from + 1, to < 0 ? timing.duration : to + 1);
  }
  const callbacks = moveEvents(animation);
  let start = 1;
  for (let k = -1; k < animation.keyframes.length - 1; k++) {
    const fields = k < 0 ? animation : animation.keyframes[k];
    const last = k < 0 ? timing.duration : start + animation.keyframes[k].duration - 1;
    const add = (kind: string, label: string, end = last) => window(kind, label, start, end);
    if (k >= 0) {
      const pose = resolvedPose(animation, k) ?? [];
      const states = new Set<unknown>(body.hurtbubbles.map((b) => pose[b.i1 * 4 + 3]));
      const special = HurtbubbleStates.filter(
        (s) => s.id >= 2 && s.id <= 8 && (states.has(s.id) || states.has(s.name))
      );
      if (special.length) add('Defense', special.map((s) => s.name).join(', '));
    }
    const changes = ['dx', 'dy', 'speed', 'accel', 'slide', 'jump', 'airborne']
      .filter((key) => fields[key] !== undefined)
      .map((key) => key + ' ' + fields[key]);
    if (changes.length) add('Motion', changes.join(', '));
    if (Array.isArray(fields.cancellable) && fields.cancellable.length)
      add('Cancel', fields.cancellable.join(', '));
    if (fields.audio) add('Audio', String(fields.audio), start);
    const spawn = fields.shot ?? fields.spawn;
    if (spawn) {
      const name = typeof spawn === 'string' ? spawn : (spawn as { name?: string }).name;
      if (typeof name === 'string' && name) add('Spawn', name, start);
    }
    if (k < 0 && Array.isArray(animation.events)) {
      for (const event of animation.events) {
        if (!event?.effect) continue;
        const label = String(event.effect);
        if (event.when === 'hitbubbles') {
          // The renderer gates this light on the first bubble and includes its end tick.
          for (const hit of timing.hits)
            if (hit.hit === 0) {
              const end = hit.first - hit.tick + animation.keyframes[hit.keyframe].duration - 1;
              window('Effect', label + ' on hitbubbles', hit.first, Math.min(end, hit.last + 1));
            }
        } else {
          window(
            'Effect',
            label,
            Number(event.start ?? 0) + 1,
            Number(event.end ?? timing.duration)
          );
        }
      }
    }
    for (const event of callbacks) {
      if (event.keyframe !== k) continue;
      const label = event.field + ' → ' + event.value;
      if (event.hit !== undefined) {
        const hit = timing.hits.find((h) => h.keyframe === k && h.hit === event.hit);
        if (hit) window('Callback', label, hit.first, hit.last);
      } else if (event.field === 'end') window('Callback', label, last, last);
      else
        add('Callback', label, ['start', 'effect', 'spawn'].includes(event.field) ? start : last);
    }
    if (k >= 0) start = last + 1;
  }
  const coverage: { frame: number; x: number; y: number; r: number; x2: number; y2: number }[] = [];
  const limited = timing.duration > 3000 || !Number.isSafeInteger(timing.duration);
  if (!limited)
    for (const w of timing.windows)
      for (let frame = w.first; frame <= w.last; frame++) {
        const { hits } = sampleFrame(body, animation, frame);
        for (const { x, y, radius, trail } of hits)
          coverage.push({ frame, x, y, r: radius, x2: trail?.x ?? x, y2: trail?.y ?? y });
      }
  let left = Infinity,
    right = -Infinity,
    top = -Infinity,
    bottom = Infinity;
  for (const { x, y, r, x2, y2 } of coverage) {
    left = Math.min(left, x - r, x2 - r);
    right = Math.max(right, x + r, x2 + r);
    top = Math.max(top, y + r, y2 + r);
    bottom = Math.min(bottom, y - r, y2 - r);
  }
  return {
    timing,
    markers,
    limited,
    coverage,
    bounds: coverage.length ? { left, right, top, bottom } : null,
  };
}
