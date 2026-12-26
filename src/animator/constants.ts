/**
 * Constants and configuration for the animator
 */

import {
  AnimationReferences,
  AnimationTypeNames,
  HandlerFields,
  HitbubbleHandlers,
  TweenNames,
} from './schema';
import type { AnimationMap, Multichoices } from './types';

/** Multichoice dropdown configurations.
 *  Tween + animation type are tight enough to require a dropdown; everything
 *  else (handler-name suggestions, etc.) goes through `valueSuggestions`. */
export const multichoice: { [s: string]: Multichoices } = {
  tween: {
    default: 'linear',
    choices: [...TweenNames],
  },
  type: {
    default: 'movement',
    choices: [...AnimationTypeNames],
  },
};

/** Handler values already used in each field of the open animation file. */
export const handlerSuggestions = (animations: AnimationMap): Record<string, string[]> => {
  const fields = new Map<string, Set<string>>();
  const collect = (source: Record<string, unknown>, slots: readonly string[]) => {
    for (const slot of slots) {
      const name = source[slot];
      if (typeof name !== 'string' || !name) continue;
      let names = fields.get(slot);
      if (!names) {
        names = new Set();
        fields.set(slot, names);
      }
      names.add(name);
    }
  };

  for (const animation of Object.values(animations)) {
    collect(animation, HandlerFields);
    for (const keyframe of animation.keyframes) {
      collect(keyframe, HandlerFields);
      if (Array.isArray(keyframe.hitbubbles)) {
        for (const hitbubble of keyframe.hitbubbles) collect(hitbubble, HitbubbleHandlers);
      }
    }
  }
  return Object.fromEntries([...fields].map(([slot, names]) => [slot, [...names].sort()]));
};

/** Free-text suggestions from the open file and the animation format. */
export const valueSuggestions = (
  handlers: Record<string, string[]>,
  animationNames: readonly string[]
): Record<string, string[]> => ({
  ...handlers,
  ...Object.fromEntries(
    Object.entries(AnimationReferences).map(([field, words]) => [
      field,
      [...words, ...animationNames],
    ])
  ),
  // As a string it limits the direction to one axis.
  directional: ['horizontal', 'vertical'],
});

/** Default types for animation properties */
export const defaultTypes: { [s: string]: string } = {
  tween: 'string',
  duration: 'number',
  interpolate: 'boolean',
  audio: 'string',
  cancellable: 'array',
  type: 'string',
  noCancel: 'array',
  iasa: 'number',
  early: 'number',
  late: 'number',
  handler: 'string',
  slid: 'string',
  transition: 'string',
  gravity: 'number',
  start: 'string',
  nodi: 'boolean',
  noFastfall: 'boolean',
  itan: 'boolean',
  interrupted: 'string',
  end: 'string',
  starKO: 'boolean',
  techable: 'boolean',
  bufferable: 'array',
  buffertime: 'number',
  platformDroppable: 'boolean',
  speed: 'number',
  slideFriction: 'number',
  friction: 'number',
  ungrabbable: 'boolean',
  effect: 'string',
  itanStart: 'number',
  itanEnd: 'number',
  grabDirections: 'number',
  helpless: 'boolean',
  disableIK: 'boolean',
  pause: 'number',
  reset: 'boolean',
  refresh: 'boolean',
  rooted: 'boolean',
  dx: 'number',
  dy: 'number',
  jumpSpeed: 'number',
  dashSpeed: 'number',
  acceleration: 'number',
  unbufferable: 'boolean',
  di: 'number',
  upward: 'number',
  fallFriction: 'number',
  noCancelInterrupt: 'boolean',
  jump: 'number',
  fullJump: 'number',
  alwaysHandle: 'boolean',
  specialDrop: 'boolean',
  shieldbrake: 'number',
  shielded: 'string',
  buffer: 'string',
  airdodgeSpeed: 'number',
  aerodynamics: 'number',
  airResistance: 'number',
  decay: 'number',
  pseudojump: 'boolean',
  ledgestall: 'boolean',
  holdingAnimation: 'string',
  heldAnimation: 'string',
  cost: 'number',
  noLedgeGrab: 'boolean',
  drain: 'number',
  release: 'string',
  drained: 'string',
  reversible: 'boolean',
  blocked: 'string',
  stageTouch: 'string',
  shot: 'object',
  slamReach: 'number',
  windup: 'number',
  scale: 'number',
  hardIK: 'boolean',
  cancel: 'number',
  canceled: 'string',
  kbFriction: 'number',
  xOffset: 'number',
  yOffset: 'number',
  airborne: 'boolean',
  moonwalkSpeed: 'number',
  initialSpeed: 'number',
  passthrough: 'boolean',
  runSpeed: 'number',
  accel: 'number',
  brake: 'number',
  footTransforms: 'object',
  armorEnd: 'number',
  onInjured: 'string',
  bufferAngle: 'number',
  collided: 'string',
  grabForce: 'number',
  interact: 'string',
  releasable: 'boolean',
  pivotx: 'number',
  pivoty: 'number',
  slide: 'number',
  effectTheme: 'string',
  effectPhase: 'string',
  effectOffset: 'array',
  riseFriction: 'number',
  angles: 'number',
  turn: 'boolean',
  jumps: 'number',
  jumpDecay: 'number',
  effectAim: 'boolean',
  repeat: 'number',
  directional: 'boolean',
  materialCues: 'array',
  variations: 'array',
  burstColor: 'array',
  setSlide: 'number',
  turning: 'boolean',
  attacking: 'boolean',
  effectDirection: 'array',
  airjump: 'boolean',
  armored: 'boolean',
  armorStart: 'number',
  cancelAs: 'array',
  clashed: 'string',
  effectScale: 'number',
  grabbed: 'string',
  injured: 'string',
  invin: 'boolean',
  invinStart: 'number',
  invinEnd: 'number',
  keepCollisions: 'boolean',
  lagCancellable: 'boolean',
  noLCancel: 'boolean',
  recoil: 'string',
  setAnimation: 'string',
  tiltAnimation: 'string',
  // Hitbubble long-tail fields (offered in the per-hitbubble "other" editor).
  if: 'string',
  next: 'boolean',
  color: 'array',
  addVelocity: 'number',
  shieldDamage: 'number',
  blockAudio: 'string',
  staleAs: 'string',
  setLag: 'number',
  lag: 'number',
  onHit: 'string',
  onBlocked: 'string',
  // Object/array-valued overrides.
  redirect: 'object',
  spawn: 'string',
  events: 'array',
  hurtbubbleModelTransforms: 'object',
};

/** Properties to exclude from the general property editor */
export const excludeProps = new Set([
  'hitbubbles',
  'keyframes',
  'hurtbubbles',
  'hurtbubbleModelTransforms',
]);
