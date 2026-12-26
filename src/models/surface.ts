/**
 * How a model's surfaces look. MTL files, stage scenes and fighter styles all
 * describe the same finishes. Authored colors are interpreted as linear RGB.
 */

import { parse } from 'jsonc-parser';
import type { StageMaterial, StageModel, StageModelPalette } from '../stage/types';
import type { ModelSlice } from './obj';

export type Rgb = readonly [number, number, number];

export interface Surface {
  procedural?: string;
  color: Rgb;
  opacity: number;
  metallic: number;
  roughness: number;
  clearcoat: number;
  clearcoatRoughness: number;
  ior: number;
  transmission: number;
  emissive: Rgb;
  emissiveStrength: number;
  unlit: boolean;
}

export const plainSurface: Surface = {
  color: [0.5, 0.5, 0.5],
  opacity: 1,
  metallic: 0,
  roughness: 0.25,
  clearcoat: 0,
  clearcoatRoughness: 0,
  ior: 1.5,
  transmission: 0,
  emissive: [0, 0, 0],
  emissiveStrength: 1,
  unlit: false,
};

/** Limits of the numbers a finish can set. The rest of its fields are not drawn here. */
const ranges = {
  opacity: [0, 1],
  metallic: [0, 1],
  roughness: [0, 1],
  clearcoat: [0, 1],
  clearcoatRoughness: [0, 1],
  ior: [1, 4],
  transmission: [0, 1],
  emissiveStrength: [0, 65504],
} as const;

const isRgb = (value: unknown): value is Rgb =>
  Array.isArray(value) && value.length >= 3 && value.every((channel) => Number.isFinite(channel));

const rgb = (value: Rgb): Rgb => [value[0], value[1], value[2]];

/** Lay sparse finish data over a surface. `palette` stands for the surface's own color. */
export const applyFinish = (surface: Surface, data: unknown): Surface => {
  if (!data || typeof data !== 'object') return surface;
  const fields = data as Record<string, unknown>;
  const out = { ...surface };
  for (const [name, [low, high]] of Object.entries(ranges)) {
    const value = fields[name];
    if (typeof value === 'number' && Number.isFinite(value)) {
      out[name as keyof typeof ranges] =
        Math.min(high, Math.max(low, value)) * (name === 'opacity' ? surface.opacity : 1);
    }
  }
  if (typeof fields.unlit === 'boolean') out.unlit = fields.unlit;
  const emissive = fields.emissive ?? fields.emissiveColor;
  if (emissive === 'palette') out.emissive = out.color;
  else if (isRgb(emissive)) out.emissive = rgb(emissive);
  return out;
};

/** Materials of an MTL file by name. */
export const parseMtl = (text: string): Map<string, Surface> => {
  const materials = new Map<string, Surface>();
  let name = '';
  let surface: Surface = plainSurface;
  let roughnessGiven = false;
  for (const line of text.split('\n')) {
    const words = line.trim().split(/\s+/);
    const value = Number(words[1]);
    const unit = Math.min(1, Math.max(0, value));
    const color = words.slice(1, 4).map(Number) as unknown as Rgb;
    switch (words[0]) {
      case 'newmtl':
        name = words[1];
        // Values the game starts from where a file says nothing.
        surface = { ...plainSurface, color: [0, 0, 0], roughness: 1 };
        roughnessGiven = false;
        break;
      case 'procedural_surface':
        surface = { ...surface, procedural: words[1] };
        break;
      case 'Kd':
        surface = { ...surface, color };
        if (words[4] !== undefined) surface.opacity = Number(words[4]);
        break;
      case 'Ns':
        if (!roughnessGiven)
          surface = { ...surface, roughness: Math.min(1, Math.max(0.08, 1 - value / 255)) };
        break;
      case 'Pr':
        surface = { ...surface, roughness: unit };
        roughnessGiven = true;
        break;
      case 'Pm':
        surface = { ...surface, metallic: unit };
        break;
      case 'Pc':
        surface = { ...surface, clearcoat: unit };
        break;
      case 'Pcr':
        surface = { ...surface, clearcoatRoughness: unit };
        break;
      case 'Pt':
        surface = { ...surface, transmission: unit };
        break;
      case 'Ke':
        surface = { ...surface, emissive: color };
        break;
      case 'd':
        surface = { ...surface, opacity: unit };
        break;
      case 'Tr':
        surface = { ...surface, opacity: 1 - unit };
        break;
      case 'finish':
        surface = applyFinish(surface, parse(line.slice(line.indexOf('finish') + 'finish'.length)));
        break;
      default:
        continue;
    }
    if (name) materials.set(name, surface);
  }
  return materials;
};

/** Finds a material's surface in an MTL file, once that file has loaded. */
export type SurfaceLookup = (library?: string, material?: string) => Surface | undefined;

/** Surfaces of a stage model, one for each slice. */
export const stageSurfaces = (
  model: StageModel,
  slices: readonly ModelSlice[],
  lookup: SurfaceLookup,
  palettes: Record<string, StageModelPalette> = {}
): Surface[] => {
  const named = typeof model.palette === 'string' ? palettes[model.palette] : model.palette;
  const colors = { ...named?.colors };
  for (const [name, color] of Object.entries(model.paletteOverrides?.colors ?? {})) {
    colors[name] = { ...color, material: { ...colors[name]?.material, ...color.material } };
  }
  return slices.map((slice) => {
    const slot = slice.material ?? 'PrimitiveDefault';
    let surface = lookup(slice.library, slice.material) ?? plainSurface;
    const material: StageMaterial | undefined = model.materialSlots?.[slot] ?? model.material;
    if (material) {
      surface = lookup(material.file, material.name) ?? surface;
      const recolor = material.recolor?.rgba;
      if (isRgb(recolor))
        surface = { ...surface, color: rgb(recolor as unknown as Rgb), opacity: recolor[3] ?? 1 };
      surface = applyFinish(surface, material);
    }
    const color = colors[model.paletteSlots?.[slot] ?? ''];
    if (color) {
      surface = {
        ...surface,
        color: rgb(color.rgba as unknown as Rgb),
        opacity: color.rgba[3] ?? 1,
      };
      for (const layer of [named?.material, model.paletteOverrides?.material, color.material]) {
        surface = applyFinish(surface, layer);
      }
    }
    return surface;
  });
};
