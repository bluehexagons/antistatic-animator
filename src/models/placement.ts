import { mat4, quat } from 'gl-matrix';
import type { EntityData } from '../animator/types';
import { radiusScales } from '../animator/rendering/character-info';
import type { StageModel, Vec3 } from '../stage/types';
import type { ModelPart } from './obj';
import { plainSurface, type Surface, type SurfaceLookup } from './surface';

export interface PlacedModel {
  key: string;
  part: ModelPart;
  matrix: mat4;
  surfaces: readonly Surface[];
}

export type PartLookup = (model: Pick<StageModel, 'name' | 'primitive'>) => ModelPart | undefined;

export const assetSurfaces = (part: ModelPart, lookup: SurfaceLookup): Surface[] =>
  part.slices.map(({ library, material }) => lookup(library, material) ?? plainSurface);

type ModelTransform = Pick<StageModel, 'scale' | 'size' | 'position' | 'rotation'>;

export const modelTransform = (
  model: ModelTransform,
  extent: number,
  standalone: boolean
): mat4 => {
  const rotation = model.rotation;
  const orientation = quat.create();
  if (Array.isArray(rotation)) quat.copy(orientation, rotation);
  else if (rotation) {
    quat.rotateX(orientation, orientation, (rotation.pitch ?? 0) * Math.PI);
    quat.rotateY(orientation, orientation, (rotation.yaw ?? 0) * Math.PI);
    quat.rotateZ(orientation, orientation, (rotation.roll ?? 0) * Math.PI);
  }

  const [x, y, z] = model.position ?? [0, 0, 0];
  const scale = [0, 1, 2].map(
    (axis) => (model.scale?.[axis] ?? 1) * (model.size ? model.size[axis] / (extent || 1) : 1)
  ) as Vec3;
  scale[1] *= -1;
  if (standalone) scale[2] *= -1;
  return mat4.fromRotationTranslationScale(mat4.create(), orientation, [x, -y, z], scale);
};

export const fighterModels = (
  character: EntityData,
  pose: readonly number[],
  transforms: readonly number[],
  part: PartLookup,
  materials: SurfaceLookup,
  surfaces = assetSurfaces
): PlacedModel[] => {
  const { hurt } = radiusScales(character);
  return character.hurtbubbles.flatMap((bone, index) => {
    const { i1, i2 } = bone;
    const radius = pose[i1 * 4 + 2] * hurt;
    if (radius <= 0 || pose[i1 * 4 + 3] === 0 || Math.max(i1, i2) * 4 + 3 >= pose.length) return [];

    const ax = pose[i1 * 4];
    const ay = -pose[i1 * 4 + 1];
    const bx = pose[i2 * 4];
    const by = -pose[i2 * 4 + 1];
    const midX = (ax + bx) / 2 + (transforms[index * 3] ?? 0);
    const midY = (ay + by) / 2 + (transforms[index * 3 + 1] ?? 0);
    const roll = ((transforms[index * 3 + 2] ?? 0) * Math.PI) / 180;
    const dx = (bx - ax) / 2;
    const dy = (by - ay) / 2;
    const half = Math.hypot(dx, dy);
    const alongX = dx * Math.cos(roll) - dy * Math.sin(roll);
    const alongY = dx * Math.sin(roll) + dy * Math.cos(roll);
    const angle = (bone.rotateModel === false ? 0 : Math.atan2(dy, dx) - Math.PI / 2) + roll;
    const depth = bone.z * hurt;
    const facing = bone.invert ? -1 : 1;
    return (bone.prefab?.models ?? []).flatMap((model, modelIndex) => {
      const mesh = part(model);
      if (!mesh) return [];
      const middle = model.alias === 'center';
      const first = model.alias === 'side1';
      const second = model.alias === 'side2';
      const end = first ? 1 : middle ? 0 : -1;
      const orientation = quat.setAxisAngle(
        quat.create(),
        [0, 0, 1],
        middle || first || second ? angle + (second ? Math.PI : 0) : 0
      );
      const size: Vec3 = middle
        ? [-radius * facing, -half, -radius * facing]
        : first || second
          ? [-radius * facing, radius, radius * facing]
          : [radius, radius, radius];
      if (size.includes(0)) return [];
      const matrix = mat4.fromRotationTranslationScale(
        mat4.create(),
        orientation,
        [midX + alongX * end, midY + alongY * end, depth],
        size
      );
      mat4.multiply(matrix, matrix, modelTransform(model, mesh.extent, false));
      return [
        { key: `${index}/${modelIndex}`, part: mesh, matrix, surfaces: surfaces(mesh, materials) },
      ];
    });
  });
};
