/**
 * Animation file format and preview rules. `npm run check:game` verifies
 * compatibility with the neighboring Antistatic checkout.
 */

import { easings } from '@bluehexagons/easing/named';

/** AnimationType — `animation.ts` */
export const AnimationTypeNames = [
  'movement',
  'attack',
  'aerial',
  'special',
  'passive',
  'shield',
  'holding',
  'tumble',
  'throw',
] as const;
export type AnimationTypeName = (typeof AnimationTypeNames)[number];

/** HurtbubbleState — `bubbles.ts` */
export const HurtbubbleStates = [
  { id: 0, name: 'phased', color: '#3d475a', desc: 'No collision; cosmetic' },
  { id: 1, name: 'normal', color: '#cdd2dc', desc: 'Standard hurtbox' },
  { id: 2, name: 'lightArmor', color: '#f0a04b', desc: 'Reduced flinch' },
  { id: 3, name: 'heavyArmor', color: '#d97a2a', desc: 'No flinch under threshold' },
  { id: 4, name: 'invincible', color: '#ffe066', desc: 'Untouchable, blocks attacks' },
  { id: 5, name: 'intangible', color: '#6aa9ff', desc: 'Passes through attacks' },
  { id: 6, name: 'protected', color: '#7adea0', desc: 'Special defensive flag' },
  { id: 7, name: 'projectileArmor', color: '#b06aff', desc: 'Armor vs projectiles' },
  { id: 8, name: 'lightProjectileArmor', color: '#9b7be0', desc: 'Light projectile armor' },
  { id: 11, name: 'decoration', color: '#555c6a', desc: 'Visual only, no collision' },
] as const;

export type HurtbubbleStateId = (typeof HurtbubbleStates)[number]['id'];

export const HurtbubbleStateById = new Map(HurtbubbleStates.map((s) => [s.id, s] as const));

/** HitbubbleType — `bubbles.ts` */
export const HitbubbleTypes = [
  'none',
  'ground',
  'aerial',
  'special',
  'object',
  'phasing',
  'grab',
  'shield',
  'wind',
  'projectile',
  'counter',
  'reflector',
  'throw',
] as const;
export type HitbubbleTypeName = (typeof HitbubbleTypes)[number];

/** HitbubbleFlag — `bubbles.ts`. Order = bit position (skip = 1<<1). */
export const HitbubbleFlags = [
  { name: 'skip', bit: 1 << 1, desc: 'Skip collision list' },
  { name: 'fixed', bit: 1 << 2, desc: 'Fixed knockback angle' },
  { name: 'ground', bit: 1 << 3, desc: 'Only hits grounded' },
  { name: 'air', bit: 1 << 4, desc: 'Only hits airborne' },
  { name: 'meteor', bit: 1 << 5, desc: 'Spike / downward force' },
  { name: 'wind', bit: 1 << 6, desc: 'No lag or stun' },
  { name: 'no_reverse', bit: 1 << 7, desc: 'Direction-locked' },
  { name: 'stale_di', bit: 1 << 8, desc: 'Stale DI bonus' },
  { name: 'no_stale', bit: 1 << 9, desc: 'Does not stale' },
  { name: 'no_self_lag', bit: 1 << 10, desc: 'No self-hitlag' },
  { name: 'no_stale_add', bit: 1 << 11, desc: 'Read staleness, don’t add' },
  { name: 'no_turnaround', bit: 1 << 12, desc: 'Don’t turn targets' },
  { name: 'contact', bit: 1 << 13, desc: 'Hurts on touch; attackers pass through' },
] as const;

/** Default knockback colors (mirrors DefaultColors in bubbles.ts).
 *  Used for the gizmo/visualization tint. */
export const HitbubbleColors: Record<string, string> = {
  // The engine starts with DefaultColors.default and only overrides the
  // named grab/throw/electric effects. Keep type colors as useful editor
  // hints without implying that the runtime has a separate palette for each.
  default: '#0fe68c',
  highhit: '#13d973',
  lowhit: '#0dd980',
  wham: '#00ff80',
  none: '#0fe68c',
  ground: '#0fe68c',
  aerial: '#0fe68c',
  special: '#0fe68c',
  projectile: '#0fe68c',
  phasing: '#0fe68c',
  grab: '#4dff80',
  throw: '#80ff80',
  shield: '#6aa9ff',
  wind: '#0fe68c',
  counter: '#0fe68c',
  reflector: '#0fe68c',
  electric: '#26ff80',
};

/** Handler slots — `handlerEvents` in `animation.ts`. The game turns the
 *  string in each one, on an animation or a keyframe, into a function. */
export const HandlerEvents = [
  'handler',
  'start',
  'end',
  'collided',
  'injured',
  'grabbed',
  'clashed',
  'interrupted',
  'blocked',
  'stageTouch',
  'effect',
  'canceled',
  'spawn',
] as const;

/** Additional fields that use slot-specific handlers. */
export const HandlerFields = [...HandlerEvents, 'interact', 'shielded', 'onInjured'] as const;

/** Hitbubble fields that name one of the character's handlers. */
export const HitbubbleHandlers = ['if', 'onHit', 'onBlocked'] as const;

/** Flags the game reads by whether the field exists, so `false` still turns them on. */
export const PresenceFlags = {
  animation: [
    'airborne',
    'lagCancellable',
    'ledgestall',
    'noCancelInterrupt',
    'noLCancel',
    'platformDroppable',
    'releasable',
    'reversible',
    'rooted',
    'starKO',
    'techable',
    'turn',
    'unbufferable',
    'ungrabbable',
  ],
  keyframe: [
    'airborne',
    'airjump',
    'directional',
    'interpolate',
    'noFastfall',
    'noLedgeGrab',
    'nodi',
    'reset',
  ],
} as const;

/** Fields that name another animation, with the other words each one accepts. */
export const AnimationReferences: Record<string, readonly string[]> = {
  transition: ['tilt'],
  tiltAnimation: [],
  setAnimation: [],
  holdingAnimation: [],
  heldAnimation: [],
  release: [],
  drained: [],
  recoil: ['none'],
  slid: ['stop', 'continue', 'cancel', 'noTeeter'],
  cancel: ['continue'],
};

/** Fields that list animations, and the group names that can stand in for them. */
export const AnimationLists = ['cancellable', 'noCancel', 'bufferable'] as const;
export const AnimationGroups = ['all', 'airjump', 'hop', 'jump', 'powershield'] as const;

/** `SAKURAI_*` in the game's base mode, `gamemodes.ts`. */
export const Sakurai = { air: 45, ground: 44, min: 32, max: 44 } as const;

/** Launch angle of a `sakurai` hit, which ignores the authored angle. */
export const sakuraiAngle = (damage: number, airborne: boolean): number => {
  if (airborne) return Sakurai.air;
  const share = (damage - Sakurai.min) / (Sakurai.max - Sakurai.min);
  return Math.max(0, Math.min(1, share)) * Sakurai.ground;
};

/** Tween names exported by the engine's @bluehexagons/easing package. */
export const TweenNames = Object.keys(easings);

/** Pack a set of flag names to the engine's bitmask. */
export const packFlags = (flags: readonly string[]): number => {
  let bits = 0;
  for (const f of flags) {
    const def = HitbubbleFlags.find((d) => d.name === f);
    if (def) bits |= def.bit;
  }
  return bits;
};

/** Unpack a bitmask to flag names. */
export const unpackFlags = (bits: number): string[] => {
  const out: string[] = [];
  for (const f of HitbubbleFlags) {
    if (bits & f.bit) out.push(f.name);
  }
  return out;
};

/** Read a hitbubble `flags` field in any of the engine-accepted authoring
 *  forms — a bitmask number, a single flag-name string, or an array of
 *  names — into a list of flag names. Unknown names are preserved. */
export const flagsToNames = (value: unknown): string[] => {
  if (typeof value === 'number') return unpackFlags(value);
  if (typeof value === 'string') return value ? [value] : [];
  if (Array.isArray(value)) return value.filter((f): f is string => typeof f === 'string' && !!f);
  return [];
};
