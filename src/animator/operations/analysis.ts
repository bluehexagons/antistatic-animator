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
  const callbacks = moveEvents(animation);
  let start = 1;
  for (let k = -1; k < animation.keyframes.length - 1; k++) {
    const fields = k < 0 ? animation : animation.keyframes[k];
    const last = k < 0 ? timing.duration : start + animation.keyframes[k].duration - 1;
    const add = (kind: string, label: string, end = last) =>
      markers.push({ kind, label, first: start, last: end });
    if (k >= 0) {
      const pose = resolvedPose(animation, k) ?? [];
      const states = new Set<unknown>(body.hurtbubbles.map((b) => pose[b.i1 * 4 + 3]));
      const special = HurtbubbleStates.filter(
        (s) => s.id >= 2 && s.id <= 8 && (states.has(s.id) || states.has(s.name))
      );
      if (special.length) add('Defense', special.map((s) => s.name).join(', '));
    }
    for (const key of ['invincible', 'intangible', 'protected', 'armor'])
      if (fields[key]) add('Defense', key);
    const changes = ['dx', 'dy', 'speed', 'accel', 'slide', 'jump', 'airborne']
      .filter((key) => fields[key] !== undefined)
      .map((key) => key + ' ' + fields[key]);
    if (changes.length) add('Motion', changes.join(', '));
    if (Array.isArray(fields.cancellable) && fields.cancellable.length)
      add('Cancel', fields.cancellable.join(', '));
    if (fields.audio) add('Audio', String(fields.audio), start);
    if (fields.shot || fields.spawn)
      add('Spawn', String((fields.shot as { name?: string })?.name ?? fields.spawn), start);
    if (Array.isArray(fields.events))
      for (const event of fields.events) if (event?.effect) add('Effect', String(event.effect));
    for (const event of callbacks)
      if (event.keyframe === k)
        add('Callback', event.field + ' → ' + event.value, event.field === 'start' ? start : last);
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
