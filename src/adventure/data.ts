import { kindOf, type Project } from '../animator/project';

export type Catalog = Partial<
  Record<'fighter' | 'npc' | 'item' | 'projectile' | 'sounds' | 'models' | 'itemMoves', string[]>
>;

export const reservedEncounterIds = ['back', 'button-map', 'help-text'];
export const safeId = /^(?!(?:prototype|constructor)$)[A-Za-z][A-Za-z0-9_-]{0,63}$/;

export function playable(project: Project, catalog: Catalog = {}): Project {
  return {
    ...project,
    stages: new Map(
      [...project.stages].filter(([file, stage]) => file.endsWith('.json') && stage.order >= 0)
    ),
    pairs: project.pairs.filter((p) => {
      const names = catalog[kindOf(p.body)];
      const stem = p.body.name.toLowerCase();
      return (
        (!names || names.includes(p.body.name)) &&
        Object.keys(p.moves).length > 0 &&
        p.file === stem + '.json' &&
        p.animFile === stem + '_anim.json'
      );
    }),
  };
}

/** The game supplies field definitions and bounds. The editor only needs the
 * subset used for spatial controls, references and cross-field checks. */
export interface Schema {
  $ref?: string;
  type?: string;
  enum?: string[];
  const?: string;
  minimum?: number;
  maximum?: number;
  properties?: Record<string, Schema>;
  required?: string[];
  items?: Schema;
  minItems?: number;
  maxItems?: number;
  oneOf?: Schema[];
  anyOf?: Schema[];
  additionalProperties?: Schema | boolean;
}
export type Scale = number | { scale: number[] };
export type Point = { x: Scale; y: Scale };
export type Actor = {
  at?: Point;
  abilities?: string[];
  equip?: string;
  enabled?: Scale;
  marked?: boolean;
};
export type Wave = {
  enabled?: Scale;
  after?: Scale;
  left?: Scale;
  repeat?: boolean;
  npcs: (Actor & { name: string; count: Scale })[];
};
export type Fight = {
  goal: string;
  label: string;
  timeLimit?: Scale;
  sport?: {
    mode: 'launch' | 'volley' | 'rally' | 'bank' | 'juggle' | 'egg';
    target: Scale;
    charge?: number;
    travel?: number;
    maxHits?: number;
  };
  dropStart?: boolean;
  relay?: boolean;
  entrances?: Point[];
  player?: Actor & { variants?: string[] };
  fighters?: (Actor & { character: string; variant?: string; level: Scale; stocks: number })[];
  waves?: Wave[];
  targets?: (Point & {
    enabled?: Scale;
    shot?: string;
    round?: number;
    grounded?: boolean;
    fade?: number;
    fighter?: string;
    glide?: { x?: Scale; y?: Scale; ticks: Scale; enabled?: Scale };
  })[];
  repair?: { radius: number; ticks: Scale };
  pickups?: (Point & { id: string; name: string })[];
  items?: { names: string[] };
  ally?: Point & { name: string; health: number };
  beacon?: Point & { radius: number };
  phases?: { id: string; damage: number; abilities: string[] }[];
};
export type LevelPiece = {
  kind: 'girder' | 'pier' | 'walk' | 'lift' | 'scaffold' | 'bay';
  wall?: 'left' | 'right';
  roof?: number;
  decking?: 'pipes' | 'rack' | 'grate';
  rise?: number;
  height?: number;
  left: number;
  right: number;
  y: number;
  travel?: { x: number; y: number; ticks: number };
};
export type Encounter = {
  id: string;
  kind?: 'scenario' | 'battle' | 'minigame';
  score?: 'damage' | 'time' | 'points' | 'distance';
  medals?: number[];
  fighterMedals?: Record<string, number[]>;
  stage?: string;
  level?: { site: string; landmark?: 'crane' | 'kiln' | 'rotor' | 'silos'; pieces: LevelPiece[] };
  fight: Fight;
  title: string;
  goal: string;
};
export type ChapterNode = {
  id: string;
  encounter: string;
  after: string[];
  requires?: string[];
  dialogue: string;
};
export type Finish = Record<string, number | string | boolean>;
export type Slot = { color?: number[]; finish?: Finish };
export type Variant = {
  base: string;
  jumpSpeed?: number;
  physics?: Record<string, number>;
  moves?: Record<string, string>;
  abilities?: string[];
  look?: Slot & { style?: number; slots?: Slot[]; seed?: number[] };
  attachments?: { bone: string; model: string; replace?: number }[];
};
export type Ability = {
  phase?: string;
  move?: string;
  on: string;
  held?: string;
  actions: { type: string; name?: string; ticks?: number }[];
};
export interface Adventure {
  encounters: Encounter[];
  campaign: { nodes: ChapterNode[]; title: string; help: string };
  variants: Record<string, Variant>;
  abilities: Record<string, Ability>;
}
export interface Source {
  catalog?: Catalog;
  revision: string;
  data: Adventure;
  schema: { definitions: Record<string, Schema> };
}
export const scaled = (n: Scale, index: number) =>
  typeof n === 'number' ? n : n.scale[index % n.scale.length];
/** Integer medal goals shown in Records. Rounding ties advance by one tick or point. */
export function medalGoals(limits: number[], basis: number, high: boolean) {
  let previous = high ? 0 : Infinity;
  return limits.map((p) => {
    const scaled = (basis * p) / 100;
    previous = high
      ? Math.max(previous + 1, Math.ceil(scaled))
      : Math.min(previous - 1, Math.floor(scaled));
    return previous;
  });
}
export function reachable(nodes: ChapterNode[], cleared: Set<string>) {
  return nodes.filter(
    (n) =>
      (!n.after.length || n.after.some((k) => cleared.has(k))) &&
      (n.requires ?? []).every((k) => cleared.has(k))
  );
}
