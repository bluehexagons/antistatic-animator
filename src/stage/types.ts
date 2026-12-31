/**
 * Stage scene authoring types copied from Antistatic's game-side schema.
 * Licensed for this repository under MIT with the maintainer's permission.
 */

export const STAGE_SCENE_SCHEMA_VERSION = 2 as const;

export type Vec2 = [number, number];
export type Vec3 = [number, number, number];
export type Vec4 = [number, number, number, number];
export type NumberRange = [number, number];

export interface StageSpawn {
  x: number;
  y: number;
  face: boolean;
}

export interface CameraAnchor {
  x: number;
  y: number;
  weight: number;
}

export interface StageMaterial {
  file: string;
  name: string;
  metallic?: number;
  roughness?: number;
  ambientOcclusion?: number;
  clearcoat?: number;
  clearcoatRoughness?: number;
  smoothClearcoat?: boolean;
  filmThickness?: number;
  surfaceMap?: null | 'iron-knuckle' | 'xenon-jade' | 'longboat-rim';
  specularIor?: number;
  opacity?: number;
  transmission?: number;
  ior?: number;
  thickness?: number;
  attenuationColor?: Vec3;
  attenuationDistance?: number;
  abbeNumber?: number;
  subsurfaceWeight?: number;
  subsurfaceRadius?: number;
  subsurfaceColor?: Vec3;
  detail?:
    | null
    | 'weave'
    | 'brushed'
    | 'hammered'
    | 'bands'
    | 'stone'
    | 'aggregate'
    | 'mineral'
    | 'ore'
    | 'slate'
    | 'ceramic'
    | 'patina'
    | 'basalt';
  detailScale?: number;
  detailNormalScale?: number;
  detailMapping?: 'auto' | 'uv' | 'box';
  detailMotion?: null | 'emission-wave' | 'sheen-wave';
  detailRotation?: number;
  detailOffsetU?: number;
  detailOffsetV?: number;
  emissive?: Vec3;
  emissiveStrength?: number;
  recolor?: { name: string; rgba: Vec4 };
}

export interface StageModel {
  id: string;
  name?: string;
  primitive?: {
    type: 'box' | 'sphere' | 'torus';
    segments?: number;
    rings?: number;
    tubeRadius?: number;
  };
  castsShadows?: boolean;
  scale?: Vec3;
  /** Target axis extents; these are half-extents for primitives, whose vertices span -1..1. */
  size?: Vec3;
  /** Model-space position. Y is up, unlike collision and spawn coordinates. */
  position?: Vec3;
  rotation?: Vec4 | { pitch?: number; yaw?: number; roll?: number };
  angularVelocity?: Vec3;
  material?: StageMaterial;
  materialSlots?: Record<string, StageMaterial>;
  palette?: string | StageModelPalette;
  paletteSlots?: Record<string, string>;
  paletteOverrides?: Partial<StageModelPalette>;
  particleCollider?:
    | false
    | 'mesh'
    | {
        name?: string;
        primitive?: StageModel['primitive'];
        scale?: Vec3;
        position?: Vec3;
        rotation?: StageModel['rotation'];
        twoSided?: boolean;
      };
}

/** Sparse finishes shared with character palettes; colors use linear RGB. */
export type StagePaletteMaterial = Omit<
  StageMaterial,
  'file' | 'name' | 'recolor' | 'specularIor' | 'emissive' | 'attenuationColor' | 'subsurfaceColor'
> & {
  emissiveColor?: Vec3 | 'palette';
  attenuationColor?: Vec3 | 'palette';
  subsurfaceColor?: Vec3 | 'palette';
};

export interface StageModelPalette {
  colors: Record<string, { rgba: Vec4; material?: StagePaletteMaterial }>;
  material?: StagePaletteMaterial;
}

export type StageCollisionFlag =
  | 'left'
  | 'right'
  | 'top'
  | 'bottom'
  | 'solid'
  | 'blastZone'
  | 'leftGrabbable'
  | 'rightGrabbable'
  | 'symmetric'
  | 'asymmetric'
  | 'grounded'
  | 'skip';

export interface StageCollision {
  id: string;
  from: Vec2;
  to: Vec2;
  flags: StageCollisionFlag[];
  model?: string;
  friction?: number;
  hazard?: StageHazard;
  properties?: Record<string, unknown>;
}

export type StageHazard =
  | { instantKO: true }
  | {
      damage?: number;
      knockback?: number;
      angle?: number;
      cooldown?: number;
      cooldownGroup?: string;
      meteor?: true;
    };

export interface StageWindZone {
  id: string;
  from: Vec2;
  to: Vec2;
  wind: Vec2;
}

/** Uses the original mesh material slot name, or PrimitiveDefault for a primitive. */
export interface StageLightEmissionSource {
  model: string;
  materialSlot: string;
  /** Exact mesh coordinates transformed by model.transform, without a Y/Z flip. Defaults to zero. */
  localPosition?: Vec3;
}

export interface StagePointLight {
  id: string;
  /** Derives world position and emission color from a model; excludes position and color. */
  emissionSource?: StageLightEmissionSource;
  position?: Vec3;
  color?: Vec3;
  /** Authored calibration multiplied by the source material's emission strength when linked. */
  intensity?: number;
  /** World units, unaffected by source model scale. */
  range?: number;
  /** World units, unaffected by source model scale. */
  sourceRadius?: number;
  castsShadows?: boolean;
}

/** Preserved JSON authoring; the editor does not simulate rectangle shading. */
export interface StageRectLight {
  id: string;
  position: Vec3;
  halfU: Vec3;
  halfV: Vec3;
  color?: Vec3;
  intensity?: number;
  range: number;
  twoSided?: boolean;
}

export interface StageDiffuseProbes {
  minimum: Vec3;
  maximum: Vec3;
  dimensions: Vec3;
  baked?: { version: 1; fingerprint: string; irradiance: number[]; cells: number[] };
}

export interface StageFogVolume {
  id: string;
  affectsSky?: boolean;
  position?: Vec3;
  radius?: number;
  density?: number;
  densityPulse?: { period: number; amount: number; phase?: number };
  color?: Vec3;
}

export interface StageParticleEmitter {
  id: string;
  shape?: 'box' | 'ellipsoid';
  target?: string;
  position?: Vec3;
  size?: Vec3;
  color?: Vec4;
  colorEnd?: Vec4;
  rate?: number;
  velocity?: Vec3;
  velocityJitter?: Vec3;
  radius?: NumberRange;
  lifetime?: NumberRange;
  gravity?: number | NumberRange;
  geometry?: boolean;
  sprite?:
    | 'diamond'
    | 'soft'
    | 'bubble'
    | 'wisp'
    | 'petal'
    | 'star'
    | 'impact'
    | 'spark'
    | 'crystal'
    | 'mineral'
    | 'metal'
    | 'ember';
  lightProbability?: number;
  lightRange?: number;
  lightRadius?: number;
  lightIntensity?: number;
  shading?: 'lit' | 'emissive';
  flicker?: number;
  opacityFadeIn?: number;
  opacityFadeOut?: number;
  scaleStart?: number;
  scaleEnd?: number;
  windInfluence?: number;
  inheritWind?: boolean;
  nearFade?: number;
  velocityStretch?: number;
}

export interface StageAnimationKeyframe {
  time: number;
  /** Collision tracks use stage Y-down coordinates; model tracks use model-space Y-up. */
  position: Vec2 | Vec3;
}

export interface StagePositionTrack {
  target: { kind: 'collision' | 'model'; id: string };
  keyframes: StageAnimationKeyframe[];
}

export interface StageMaterialKeyframe {
  time: number;
  value: Vec3 | number;
  position?: never;
}

export interface StageMaterialTrack {
  target: {
    kind: 'material';
    id: string;
    /** Original source slot, never the replacement material name. */
    materialSlot: string;
    property: 'emissive' | 'emissiveStrength';
  };
  keyframes: StageMaterialKeyframe[];
}

export interface StageRotationTrack {
  target: { kind: 'collision'; id: string; property: 'rotation' };
  pivot: Vec2;
  keyframes: { time: number; angle: number; offset?: Vec2; position?: never }[];
}
export const isStageRotationTrack = (track: StageAnimationTrack): track is StageRotationTrack =>
  track.target.kind === 'collision' &&
  'property' in track.target &&
  track.target.property === 'rotation';
export type StageAnimationTrack = StagePositionTrack | StageMaterialTrack | StageRotationTrack;

export const isStageMaterialTrack = (track: StageAnimationTrack): track is StageMaterialTrack =>
  track.target.kind === 'material';

export interface StageAnimation {
  id: string;
  autoplay?: boolean;
  loop?: boolean;
  pingPong?: boolean;
  randomStart?: boolean;
  speed?: number;
  duration?: number;
  tracks: StageAnimationTrack[];
}

export interface StageScene {
  schemaVersion: typeof STAGE_SCENE_SCHEMA_VERSION;
  models?: StageModel[];
  platformModels?: string[];
  palettes?: Record<string, StageModelPalette>;
  collision?: StageCollision[];
  windZones?: StageWindZone[];
  collisionModel?: {
    depth?: number;
    thickness?: number;
    z?: number;
    castsShadows?: boolean;
    material?: StageMaterial;
  };
  animations?: StageAnimation[];
  effects?: {
    rectLights?: StageRectLight[];
    diffuseProbes?: StageDiffuseProbes;
    pointLights?: StagePointLight[];
    fogVolumes?: StageFogVolume[];
    particleEmitters?: StageParticleEmitter[];
  };
}

export interface StageLighting {
  bloom?: { strength?: number; threshold?: number; knee?: number; radius?: number };
  sunDirection?: Vec3;
  sunColor?: Vec3;
  sunIntensity?: number;
  ambientColor?: Vec3;
  backgroundColor?: Vec3;
  sky?: {
    zenithColor?: Vec3;
    horizonColor?: Vec3;
    groundColor?: Vec3;
    horizonHeight?: number;
    gradientPower?: number;
    sunDirection?: Vec3;
    sunColor?: Vec3;
    sunRadius?: number;
    cloudColor?: Vec3;
    cloudCoverage?: number;
    cloudScale?: number;
    stars?: number;
  };
  reflectionProbe?: Partial<
    Record<'positiveX' | 'negativeX' | 'positiveY' | 'negativeY' | 'positiveZ' | 'negativeZ', Vec3>
  >;
  caustics?: { center: Vec3; halfSize: Vec3; color: Vec3; wavelength: number };
  environmentMap?: string;
  environmentRotation?: number;
  fogNear?: number;
  atmosphere?: {
    color?: Vec3;
    density?: number;
    height?: number;
    heightFalloff?: number;
    smokeDensity?: number;
    smokeScale?: number;
    smokeSpeed?: number;
    smokeDirection?: Vec3;
    wind?: Vec3;
    sunScattering?: number;
    pointLightScattering?: number;
    anisotropy?: number;
  };
  colorGrading?: {
    tint?: Vec3;
    saturation?: number;
    contrast?: number;
    exposure?: number;
    vignette?: number;
  };
}

export interface StageDocument {
  name: string;
  order: number;
  kind?: '' | 'neutral' | 'counterpick' | 'misc';
  blastLeft?: number;
  blastTop?: number;
  blastBottom?: number;
  blastRight?: number;
  anchors: CameraAnchor[];
  entrances: StageSpawn[];
  spawns: StageSpawn[];
  scaleX?: number;
  scaleY?: number;
  symmetric?: boolean;
  pivot?: number;
  reverbPreset?: 'none' | 'largeRoom' | 'hangar' | 'cave' | 'generic' | 'plain' | 'outdoor';
  lighting?: StageLighting;
  scene: StageScene;
}

export type StageSelectionKind =
  | 'stage'
  | 'model'
  | 'collision'
  | 'windZone'
  | 'pointLight'
  | 'fogVolume'
  | 'particleEmitter'
  | 'animation';

export interface StageSelection {
  kind: StageSelectionKind;
  id?: string;
}
