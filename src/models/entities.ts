import { mat4 } from 'gl-matrix';
import { parseAnimationDocument, parseCharacterDocument } from '../animator/parsing';
import type { AnimationMap, EntityData } from '../animator/types';
import { assetSurfaces, modelTransform, type PartLookup, type PlacedModel } from './placement';
import type { SurfaceLookup } from './surface';

interface ItemModel {
  name: string;
  scale: number;
  base: number;
  grip?: [number, number];
  parts?: string[];
}

interface EntityPreviewData {
  character: EntityData;
  animations: AnimationMap;
}

export interface PreviewItem extends EntityPreviewData {
  kind: 'item';
  model: ItemModel;
  rest?: number[][];
}

export interface PreviewNpc extends EntityPreviewData {
  kind: 'npc';
  parts: string[];
  frames: Record<string, (number[] | null)[][]>;
}

export type PreviewEntity = PreviewItem | PreviewNpc;
export interface PreviewFighter extends EntityPreviewData {
  kind: 'fighter';
}

export interface PreviewCatalog {
  entities: PreviewEntity[];
  fighterMoves: Map<string, AnimationMap>;
}

const record = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);
const strings = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((name) => typeof name === 'string' && name.length > 0);
const numbers = (value: unknown, size: number): value is number[] =>
  Array.isArray(value) && value.length === size && value.every(Number.isFinite);

export const parsePreviewCatalog = (text: string): PreviewCatalog => {
  const manifest: unknown = JSON.parse(text);
  if (!record(manifest) || manifest.version !== 1 || !Array.isArray(manifest.entities))
    throw new Error('Unsupported preview data format');
  const names = new Set<string>();
  const entities = manifest.entities.map((entry): PreviewEntity => {
    if (!record(entry)) throw new Error('Invalid preview entity');
    const character = parseCharacterDocument(JSON.stringify(entry.character));
    if (names.has(character.name)) throw new Error(`Duplicate preview entity: ${character.name}`);
    names.add(character.name);
    const animations = parseAnimationDocument(JSON.stringify(entry.animations));
    if (entry.kind === 'item' && record(entry.model)) {
      const { name, scale, base, grip, parts } = entry.model;
      const { rest } = entry;
      if (
        typeof name === 'string' &&
        name &&
        typeof scale === 'number' &&
        Number.isFinite(scale) &&
        scale > 0 &&
        typeof base === 'number' &&
        Number.isFinite(base) &&
        (grip === undefined || numbers(grip, 2)) &&
        (parts === undefined || strings(parts)) &&
        (rest === undefined ||
          (Array.isArray(rest) &&
            rest.length === 1 + (parts?.length ?? 0) &&
            rest.every((matrix) => numbers(matrix, 16))))
      ) {
        return {
          kind: 'item',
          character,
          animations,
          model: { name, scale, base, grip: grip as ItemModel['grip'], parts },
          rest,
        };
      }
    }
    if (entry.kind === 'npc' && strings(entry.parts) && record(entry.frames)) {
      const parts = entry.parts;
      const frames: PreviewNpc['frames'] = Object.fromEntries(
        Object.entries(entry.frames).map(([name, values]) => {
          if (
            !Array.isArray(values) ||
            !values.every(
              (frame) =>
                Array.isArray(frame) &&
                frame.length === parts.length &&
                frame.every((matrix) => matrix === null || numbers(matrix, 16))
            )
          )
            throw new Error(`Invalid NPC frames for ${character.name} ${name}`);
          return [name, values];
        })
      );
      return { kind: 'npc', character, animations, parts, frames };
    }
    throw new Error(`Invalid preview model for ${character.name}`);
  });
  const fighterMoves = new Map<string, AnimationMap>();
  if (manifest.fighterMoves !== undefined) {
    if (!record(manifest.fighterMoves)) throw new Error('Invalid fighter item moves');
    for (const [name, moves] of Object.entries(manifest.fighterMoves)) {
      fighterMoves.set(name, parseAnimationDocument(JSON.stringify(moves)));
    }
  }
  return { entities, fighterMoves };
};

export const fighterParts = (character: EntityData): string[] =>
  character.hurtbubbles.flatMap(({ prefab }) =>
    Array.isArray(prefab?.models) ? prefab.models.map(({ name }) => name) : []
  );

export const entityParts = (entity: PreviewEntity | PreviewFighter): string[] => {
  if (entity.kind === 'fighter') return fighterParts(entity.character);
  return entity.kind === 'item' ? [entity.model.name, ...(entity.model.parts ?? [])] : entity.parts;
};

export const previewEntityModels = (
  entity: PreviewEntity,
  animation: string,
  frame: number,
  lookup: PartLookup,
  materials: SurfaceLookup,
  held?: { x: number; y: number; z: number; factor: number }
): PlacedModel[] => {
  const names = entityParts(entity);
  if (entity.kind === 'npc') {
    const sample = Object.hasOwn(entity.frames, animation) ? entity.frames[animation][frame] : null;
    if (!sample) return [];
    return names.flatMap((name, index) => {
      const part = lookup({ name });
      const matrix = sample[index];
      return part && matrix
        ? [
            {
              key: `npc/${index}`,
              part,
              matrix: new Float32Array(matrix),
              surfaces: assetSurfaces(part, materials),
            },
          ]
        : [];
    });
  }

  const { model } = entity;
  const scale = model.scale * (held?.factor ?? 1);
  const grip = model.grip ?? [0, 0];
  const position = held
    ? ([held.x - grip[0] * scale, held.y - grip[1] * scale, held.z] as const)
    : ([0, model.base * scale, 0] as const);
  const matrix = modelTransform({ position: [...position], scale: [scale, scale, scale] }, 1, true);
  const rest = entity.rest;
  const fromRest = held && rest ? mat4.invert(mat4.create(), rest[0] as mat4) : null;
  if (fromRest) mat4.multiply(fromRest, matrix, fromRest);
  return names.flatMap((name, index) => {
    const part = lookup({ name });
    const authored = rest?.[index];
    const placed =
      authored && (!held || fromRest) ? new Float32Array(authored) : mat4.clone(matrix);
    if (authored && fromRest) mat4.multiply(placed, fromRest, placed);
    return part
      ? [
          {
            key: `item/${index}`,
            part,
            matrix: placed,
            surfaces: assetSurfaces(part, materials),
          },
        ]
      : [];
  });
};

export const heldItemModels = (
  item: PreviewItem,
  character: EntityData,
  pose: readonly number[],
  lookup: PartLookup,
  surface: SurfaceLookup
): PlacedModel[] => {
  const grip = character.itemGrip as { point?: number; x?: number; y?: number } | undefined;
  if (typeof grip?.point !== 'number' || !Number.isInteger(grip.point)) return [];
  const offset = grip.point * 4;
  const x = pose[offset];
  const y = pose[offset + 1];
  if (!Number.isFinite(x) || !Number.isFinite(y) || pose[offset + 3] === 0) return [];
  const bone = character.hurtbubbles.find(({ i1, i2 }) => i1 === grip.point || i2 === grip.point);
  const factor = 1 / (Number(character.skeletonScale) || 1);
  return previewEntityModels(item, 'idle', 0, lookup, surface, {
    x: x + (grip.x ?? 0),
    y: y + (grip.y ?? 0),
    z: (bone?.z ?? 0) * (Number(character.bubbleScale) || 1) * factor,
    factor,
  });
};
