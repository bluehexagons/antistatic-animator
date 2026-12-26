import { mat4, vec3 } from 'gl-matrix';
import type { StageAnimationPreview } from '../stage/animation';
import type { StageDocument, Vec3 } from '../stage/types';
import { modelPositionToWorld } from '../stage/view';
import { modelTransform, type PartLookup, type PlacedModel } from './placement';
import { stageSurfaces, type Rgb, type SurfaceLookup } from './surface';

export const stageAssets = ({ scene }: StageDocument) => ({
  names: (scene.models ?? []).flatMap((model) =>
    model.name && !model.primitive ? [model.name] : []
  ),
  libraries: (scene.models ?? []).flatMap((model) =>
    [model.material, ...Object.values(model.materialSlots ?? {})].flatMap(
      (material) => material?.file || []
    )
  ),
});

export const stageModels = (
  stage: StageDocument,
  animated: StageAnimationPreview,
  lookup: PartLookup,
  materials: SurfaceLookup
): PlacedModel[] =>
  (stage.scene.models ?? []).flatMap((model) => {
    const part = lookup(model);
    if (!part) return [];
    const matrix = modelTransform(model, part.extent, true);
    const angle = animated.rotations.get(model.id);
    const position =
      animated.models.get(model.id) ?? modelPositionToWorld(model.position ?? [0, 0, 0]);
    if (angle) {
      matrix[12] = matrix[13] = matrix[14] = 0;
      mat4.multiply(matrix, mat4.fromZRotation(mat4.create(), angle), matrix);
    }
    [matrix[12], matrix[13], matrix[14]] = position;
    const emission = animated.materials.get(model.id);
    const surfaces = stageSurfaces(model, part.slices, materials, stage.scene.palettes).map(
      (surface, index) => ({
        ...surface,
        ...emission?.get((part.slices[index].material ?? 'PrimitiveDefault').trim()),
      })
    );
    return [{ key: model.id, part, matrix, surfaces }];
  });

export interface PointLightData {
  position: Vec3;
  color: Rgb;
  strength: number;
  range: number;
}

export interface SceneLighting {
  ambient: Rgb;
  sun: Rgb;
  sunDirection: Vec3;
  sunIntensity: number;
  background?: Rgb;
  points: PointLightData[];
}

export const stageLighting = (
  stage: StageDocument,
  models: readonly PlacedModel[]
): SceneLighting => {
  const { lighting } = stage;
  const points: PointLightData[] = [];
  const byId = new Map(models.map((model) => [model.key.trim(), model]));
  for (const light of stage.scene.effects?.pointLights ?? []) {
    let position = light.position;
    let color: Rgb = light.color ?? [1, 1, 1];
    let strength = light.intensity ?? 1;
    if (light.emissionSource) {
      const source = light.emissionSource;
      const model = byId.get(source.model.trim());
      const index =
        model?.part.slices.findIndex(
          (slot) => (slot.material ?? 'PrimitiveDefault').trim() === source.materialSlot.trim()
        ) ?? -1;
      if (!model || index < 0) continue;
      position = [
        ...vec3.transformMat4(vec3.create(), source.localPosition ?? [0, 0, 0], model.matrix),
      ] as Vec3;
      color = model.surfaces[index].emissive;
      strength *= model.surfaces[index].emissiveStrength;
    }
    if (position && strength > 0)
      points.push({ position, color, strength, range: light.range ?? 100 });
  }
  return {
    ambient: lighting?.ambientColor ?? [0.38, 0.4, 0.45],
    sun: lighting?.sunColor ?? [1, 0.96, 0.9],
    sunDirection: lighting?.sunDirection ?? [-0.4, -0.7, -0.5],
    sunIntensity: lighting?.sunIntensity ?? 2,
    background: lighting?.sky?.horizonColor ?? lighting?.backgroundColor,
    points,
  };
};

/** Use the original mesh slot for lookup, even when the stage replaces its material. */
export function materialIssues(stage: StageDocument, lookup: PartLookup, surface: SurfaceLookup) {
  const issues: { path: string; message: string }[] = [];
  for (const model of stage.scene.models ?? []) {
    const part = lookup(model);
    const path = '/scene/models/' + model.id;
    if (!part) {
      if (model.name) issues.push({ path, message: 'Missing model ' + model.name });
      continue;
    }
    const slots = new Set(part.slices.map((s) => s.material ?? 'PrimitiveDefault'));
    const required = new Set([
      ...Object.keys(model.materialSlots ?? {}),
      ...Object.keys(model.paletteSlots ?? {}),
    ]);
    for (const light of stage.scene.effects?.pointLights ?? []) {
      const link = light.emissionSource;
      if (link && link.model.trim() === model.id.trim()) required.add(link.materialSlot.trim());
    }
    for (const animation of stage.scene.animations ?? [])
      for (const { target } of animation.tracks)
        if (target.kind === 'material' && target.id.trim() === model.id.trim())
          required.add(target.materialSlot.trim());
    for (const slot of required)
      if (!slots.has(slot)) issues.push({ path, message: 'Unknown source material slot ' + slot });
    const checked = new Set<string>();
    const finishes = stageSurfaces(model, part.slices, surface, stage.scene.palettes);
    for (const [i, slice] of part.slices.entries()) {
      const slot = slice.material ?? 'PrimitiveDefault';
      if (checked.has(slot)) continue;
      checked.add(slot);
      const replacement = model.materialSlots?.[slot] ?? model.material;
      const result = finishes[i];
      if (replacement && !surface(replacement.file, replacement.name))
        issues.push({
          path,
          message: slot + ' uses missing material ' + replacement.name + ' in ' + replacement.file,
        });
      else if (result.procedural && result.opacity < 1)
        issues.push({
          path,
          message:
            slot +
            ' uses procedural surface ' +
            result.procedural +
            '. Keep opacity and color alpha at 1 or choose a different material.',
        });
    }
  }
  return issues;
}
