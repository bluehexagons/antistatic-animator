import type { ErrorObject } from 'ajv';
import * as JSONC from 'jsonc-parser';
import validateSchema from 'virtual:stage-validator';
import type {
  StageAnimation,
  StageCollision,
  StageDocument,
  StageFogVolume,
  StageModel,
  StageParticleEmitter,
  StagePointLight,
  StageSelection,
  StageSelectionKind,
} from './types';
import { isStageRotationTrack, isStageMaterialTrack, STAGE_SCENE_SCHEMA_VERSION } from './types';

export interface StageIssue {
  path: string;
  message: string;
}

export interface StageParseResult {
  document: StageDocument | null;
  issues: StageIssue[];
}

export interface StageSceneItem {
  selection: StageSelection;
  label: string;
  badge: string;
}

const formattingOptions: JSONC.FormattingOptions = { tabSize: 2, insertSpaces: true, eol: '\n' };

const schemaIssue = (error: ErrorObject): StageIssue => ({
  path: error.instancePath || '/',
  message: error.message ?? 'invalid value',
});

const schemaIssues = (value: unknown): StageIssue[] => {
  if (validateSchema(value)) return [];
  return (validateSchema.errors ?? []).map(schemaIssue);
};

const semanticIssues = (stage: StageDocument): StageIssue[] => {
  const issues: StageIssue[] = [];
  const blastBounds = [stage.blastLeft, stage.blastTop, stage.blastBottom, stage.blastRight];
  if (blastBounds.every((value) => value !== undefined)) {
    const scaleX = stage.scaleX ?? 1;
    const scaleY = stage.scaleY ?? 1;
    if (stage.blastLeft! * scaleX >= stage.blastRight! * scaleX) {
      issues.push({ path: '/blastLeft', message: 'must resolve left of blastRight' });
    }
    if (stage.blastTop! * scaleY >= stage.blastBottom! * scaleY) {
      issues.push({ path: '/blastTop', message: 'must resolve above blastBottom' });
    }
  }
  const collectIds = (kind: string, values: { id: string }[] | undefined) => {
    const ids = new Set<string>();
    for (const value of values ?? []) {
      const id = value.id.trim();
      if (ids.has(id)) issues.push({ path: `/scene/${kind}`, message: `duplicate id "${id}"` });
      ids.add(id);
    }
    return ids;
  };
  const modelIds = collectIds('models', stage.scene.models);
  const collisionIds = collectIds('collision', stage.scene.collision);
  collectIds('windZones', stage.scene.windZones);
  const pointIds = collectIds('effects/pointLights', stage.scene.effects?.pointLights);
  const rectIds = collectIds('effects/rectLights', stage.scene.effects?.rectLights);
  for (const id of rectIds) {
    if (pointIds.has(id))
      issues.push({
        path: '/scene/effects/rectLights',
        message: `duplicate local light id "${id}"`,
      });
  }
  for (const light of stage.scene.effects?.rectLights ?? []) {
    const u = light.halfU.map(Math.fround),
      v = light.halfV.map(Math.fround);
    const area = Math.hypot(
      u[1] * v[2] - u[2] * v[1],
      u[2] * v[0] - u[0] * v[2],
      u[0] * v[1] - u[1] * v[0]
    );
    if (
      area < 1e-6 ||
      Math.fround(light.range) <= 0 ||
      [...light.position, ...u, ...v].some((value) => Math.abs(value) > 1e6) ||
      (light.color ?? [1, 1, 1]).some((value) => value < 0 || value * (light.intensity ?? 1) > 1e6)
    ) {
      issues.push({
        path: `/scene/effects/rectLights/${light.id}`,
        message: 'invalid rectangle area, range, coordinates or radiance',
      });
    }
  }
  const volume = stage.scene.effects?.diffuseProbes;
  if (volume) {
    const path = '/scene/effects/diffuseProbes';
    if (
      volume.minimum.some((value, i) => Math.fround(value) >= Math.fround(volume.maximum[i])) ||
      [...volume.minimum, ...volume.maximum].some((value) => Math.abs(value) > 1e6)
    ) {
      issues.push({ path, message: 'invalid diffuse probe volume bounds' });
    }
    if (
      volume.baked &&
      (volume.baked.irradiance.length !== volume.dimensions.reduce((a, b) => a * b, 1) * 18 ||
        volume.baked.cells.length !== volume.dimensions.reduce((a, b) => a * (b - 1), 1))
    ) {
      issues.push({ path, message: 'diffuse probe data does not match grid dimensions' });
    }
    if (
      volume.baked &&
      (stage.scene.animations?.length ||
        stage.lighting?.environmentMap ||
        stage.scene.models?.some((model) => model.angularVelocity?.some((value) => value !== 0)))
    ) {
      issues.push({
        path,
        message: 'baked probes require a static stage with an analytic environment',
      });
    }
  }
  collectIds('effects/fogVolumes', stage.scene.effects?.fogVolumes);
  collectIds('effects/particleEmitters', stage.scene.effects?.particleEmitters);
  collectIds('animations', stage.scene.animations);

  const checkMaterialSlot = (slot: string, primitive: boolean, path: string) => {
    if (slot !== slot.trim()) {
      issues.push({ path, message: 'source material slots must not have surrounding whitespace' });
    } else if (primitive && slot !== 'PrimitiveDefault') {
      issues.push({
        path,
        message: `unknown primitive material slot "${slot}"; expected "PrimitiveDefault"`,
      });
    }
  };
  for (const model of stage.scene.models ?? []) {
    for (const field of ['materialSlots', 'paletteSlots'] as const) {
      for (const slot of Object.keys(model[field] ?? {})) {
        checkMaterialSlot(slot, !!model.primitive, `/scene/models/${model.id}/${field}/${slot}`);
      }
    }
    if (model.palette === undefined) continue;
    const palette =
      typeof model.palette === 'string'
        ? Object.hasOwn(stage.scene.palettes ?? {}, model.palette)
          ? stage.scene.palettes![model.palette]
          : undefined
        : model.palette;
    if (!palette) {
      issues.push({
        path: `/scene/models/${model.id}/palette`,
        message: `unknown palette "${model.palette}"`,
      });
      continue;
    }
    const colors = { ...palette.colors, ...model.paletteOverrides?.colors };
    for (const [slot, color] of Object.entries(model.paletteSlots ?? {})) {
      if (!Object.hasOwn(colors, color))
        issues.push({
          path: `/scene/models/${model.id}/paletteSlots/${slot}`,
          message: `unknown palette color "${color}"`,
        });
    }
  }

  for (const collision of stage.scene.collision ?? []) {
    const directions = collision.flags.filter((flag) =>
      ['left', 'right', 'top', 'bottom'].includes(flag)
    );
    if (directions.length !== 1) {
      issues.push({
        path: `/scene/collision/${collision.id}/flags`,
        message: 'must have exactly one surface direction',
      });
    }
    if (collision.model && !modelIds.has(collision.model.trim())) {
      issues.push({
        path: `/scene/collision/${collision.id}/model`,
        message: `unknown model "${collision.model}"`,
      });
    }
  }
  for (const light of stage.scene.effects?.pointLights ?? []) {
    const source = light.emissionSource;
    if (!source) continue;
    const path = `/scene/effects/pointLights/${light.id}/emissionSource`;
    const model = stage.scene.models?.find((item) => item.id.trim() === source.model.trim());
    if (!model) {
      issues.push({ path: `${path}/model`, message: `unknown model "${source.model}"` });
    } else {
      // Imported mesh slot inventories live in assets, which the editor does not load.
      checkMaterialSlot(source.materialSlot.trim(), !!model.primitive, `${path}/materialSlot`);
    }
  }
  for (const emitter of stage.scene.effects?.particleEmitters ?? []) {
    if (emitter.target && !modelIds.has(emitter.target.trim())) {
      issues.push({
        path: `/scene/effects/particleEmitters/${emitter.id}/target`,
        message: `unknown model "${emitter.target}"`,
      });
    }
    for (const [property, value] of [
      ['radius', emitter.radius],
      ['lifetime', emitter.lifetime],
      ['gravity', Array.isArray(emitter.gravity) ? emitter.gravity : undefined],
    ] as const) {
      if (value && value[0] > value[1]) {
        issues.push({
          path: `/scene/effects/particleEmitters/${emitter.id}/${property}`,
          message: 'minimum must not exceed maximum',
        });
      }
    }
  }
  const motionTracks = (stage.scene.animations ?? [])
    .flatMap((animation) => animation.tracks)
    .filter((track) => track.target.kind !== 'material');
  for (const track of motionTracks.filter(isStageRotationTrack)) {
    const path = `/scene/animations/rotation/${track.target.id}`;
    if ((stage.scaleX ?? 1) !== 1 || (stage.scaleY ?? 1) !== 1 || stage.symmetric)
      issues.push({
        path,
        message: 'rotation tracks require unscaled, explicitly authored collision',
      });
    const collision = stage.scene.collision?.find(
      (face) => face.id.trim() === track.target.id.trim()
    );
    if (!collision) continue;
    const modelId = collision.model?.trim();
    const competing = motionTracks.some(
      (other) =>
        other !== track &&
        (other.target.kind === 'model'
          ? modelId && other.target.id.trim() === modelId
          : other.target.id.trim() === collision.id.trim() ||
            (modelId &&
              stage.scene.collision?.some(
                (face) =>
                  face.id.trim() === other.target.id.trim() && face.model?.trim() === modelId
              )))
    );
    if (
      competing ||
      (modelId &&
        stage.scene.models?.some(
          (model) =>
            model.id.trim() === modelId && model.angularVelocity?.some((value) => value !== 0)
        ))
    )
      issues.push({
        path,
        message: 'rotation must exclusively own its linked collision hull and model motion',
      });
  }
  for (const animation of stage.scene.animations ?? []) {
    const targets = new Set<string>();
    let lastKeyframeTime = 0;
    for (const track of animation.tracks) {
      const materialTrack = isStageMaterialTrack(track);
      const rotationTrack = isStageRotationTrack(track);
      const targetKey = JSON.stringify(
        materialTrack
          ? [
              'material',
              track.target.id.trim(),
              track.target.materialSlot.trim(),
              track.target.property,
            ]
          : [track.target.kind, track.target.id.trim(), ...(rotationTrack ? ['rotation'] : [])]
      );
      if (targets.has(targetKey)) {
        issues.push({
          path: `/scene/animations/${animation.id}/tracks`,
          message: `duplicate target "${targetKey}"`,
        });
      }
      targets.add(targetKey);
      const ids = track.target.kind === 'collision' ? collisionIds : modelIds;
      if (!ids.has(track.target.id.trim())) {
        issues.push({
          path: `/scene/animations/${animation.id}/tracks`,
          message: `unknown ${track.target.kind} "${track.target.id}"`,
        });
      }
      if (isStageMaterialTrack(track)) {
        const model = stage.scene.models?.find((item) => item.id.trim() === track.target.id.trim());
        if (model) {
          checkMaterialSlot(
            track.target.materialSlot,
            !!model.primitive,
            `/scene/animations/${animation.id}/tracks`
          );
        }
      }
      const times = new Set<number>();
      let previousTime = -Infinity;
      const dimensions = track.target.kind === 'model' ? 3 : 2;
      for (const keyframe of track.keyframes) {
        lastKeyframeTime = Math.max(lastKeyframeTime, keyframe.time);
        if (
          !materialTrack &&
          !rotationTrack &&
          keyframe.position &&
          keyframe.position.length !== dimensions
        ) {
          issues.push({
            path: `/scene/animations/${animation.id}/tracks/${targetKey}`,
            message: `${track.target.kind} keyframes must have exactly ${dimensions} coordinates`,
          });
        }
        if (times.has(keyframe.time)) {
          issues.push({
            path: `/scene/animations/${animation.id}/tracks/${targetKey}`,
            message: `duplicate keyframe time ${keyframe.time}`,
          });
        } else if ((materialTrack || rotationTrack) && keyframe.time < previousTime) {
          issues.push({
            path: `/scene/animations/${animation.id}/tracks/${targetKey}`,
            message: 'animation keyframe times must be in increasing order',
          });
        }
        times.add(keyframe.time);
        previousTime = keyframe.time;
      }
    }
    if (animation.duration !== undefined && animation.duration < lastKeyframeTime) {
      issues.push({
        path: `/scene/animations/${animation.id}/duration`,
        message: `must include the final keyframe at time ${lastKeyframeTime}`,
      });
    }
  }
  return issues;
};

export const validateStageDocument = (value: unknown): StageIssue[] => {
  const issues = schemaIssues(value);
  return issues.length > 0 ? issues : semanticIssues(value as StageDocument);
};

export const parseStageDocument = (source: string): StageParseResult => {
  const parseErrors: JSONC.ParseError[] = [];
  const value = JSONC.parse(source, parseErrors);
  if (parseErrors.length > 0) {
    return {
      document: null,
      issues: parseErrors.map((error) => ({
        path: '/',
        message: JSONC.printParseErrorCode(error.error),
      })),
    };
  }
  const schemaValidationIssues = schemaIssues(value);
  if (schemaValidationIssues.length > 0) return { document: null, issues: schemaValidationIssues };
  const document = value as StageDocument;
  return { document, issues: semanticIssues(document) };
};

/** Where a new stage named `name` is saved. */
export const stagePathFor = (name: string): string =>
  `stages/${name.toLowerCase().replace(/[^a-z0-9_-]+/g, '') || 'stage'}.json`;

export const createStageDocument = (name = 'New Stage'): StageDocument => ({
  name,
  order: 0,
  anchors: [{ x: 0, y: 0, weight: 1 }],
  entrances: [
    { x: -100, y: 0, face: true },
    { x: 100, y: 0, face: false },
  ],
  spawns: [
    { x: -60, y: 0, face: true },
    { x: 60, y: 0, face: false },
  ],
  scene: {
    schemaVersion: STAGE_SCENE_SCHEMA_VERSION,
    collision: [
      {
        id: 'main-platform',
        from: [-200, 0],
        to: [200, 0],
        flags: ['top', 'solid', 'leftGrabbable', 'rightGrabbable', 'blastZone'],
      },
    ],
  },
});

const idFor = (prefix: string, existing: { id: string }[] | undefined): string => {
  const ids = new Set((existing ?? []).map((item) => item.id.trim()));
  let index = 0;
  while (ids.has(`${prefix}-${index}`)) index++;
  return `${prefix}-${index}`;
};

export const stageSceneItems = (stage: StageDocument): StageSceneItem[] => [
  { selection: { kind: 'stage' }, label: 'Stage settings', badge: 'stage' },
  ...(stage.scene.models ?? []).map((item) => ({
    selection: { kind: 'model' as const, id: item.id },
    label: item.id,
    badge: 'model',
  })),
  ...(stage.scene.collision ?? []).map((item) => ({
    selection: { kind: 'collision' as const, id: item.id },
    label: item.id,
    badge: 'collision',
  })),
  ...(stage.scene.effects?.pointLights ?? []).map((item) => ({
    selection: { kind: 'pointLight' as const, id: item.id },
    label: item.id,
    badge: 'light',
  })),
  ...(stage.scene.effects?.fogVolumes ?? []).map((item) => ({
    selection: { kind: 'fogVolume' as const, id: item.id },
    label: item.id,
    badge: 'fog',
  })),
  ...(stage.scene.effects?.particleEmitters ?? []).map((item) => ({
    selection: { kind: 'particleEmitter' as const, id: item.id },
    label: item.id,
    badge: 'particles',
  })),
  ...(stage.scene.animations ?? []).map((item) => ({
    selection: { kind: 'animation' as const, id: item.id },
    label: item.id,
    badge: 'animation',
  })),
];

const ensureEffects = (stage: StageDocument) => (stage.scene.effects ??= {});

export const addStageSceneItem = (
  stage: StageDocument,
  kind: Exclude<StageSelectionKind, 'stage'>
): StageSelection => {
  switch (kind) {
    case 'model': {
      const models = (stage.scene.models ??= []);
      const item: StageModel = {
        id: idFor('model', models),
        primitive: { type: 'box' },
        position: [0, 0, 0],
        size: [50, 50, 50],
      };
      models.push(item);
      return { kind, id: item.id };
    }
    case 'collision': {
      const collision = (stage.scene.collision ??= []);
      const item: StageCollision = {
        id: idFor('collision', collision),
        from: [-50, 0],
        to: [50, 0],
        flags: ['top', 'solid'],
      };
      collision.push(item);
      return { kind, id: item.id };
    }
    case 'pointLight': {
      const lights = (ensureEffects(stage).pointLights ??= []);
      const item: StagePointLight = {
        id: idFor('point-light', lights),
        position: [0, -100, 100],
        color: [1, 1, 1],
        intensity: 1000,
        range: 500,
      };
      lights.push(item);
      return { kind, id: item.id };
    }
    case 'fogVolume': {
      const volumes = (ensureEffects(stage).fogVolumes ??= []);
      const item: StageFogVolume = {
        id: idFor('fog-volume', volumes),
        position: [0, 0, 0],
        radius: 150,
        density: 0.001,
      };
      volumes.push(item);
      return { kind, id: item.id };
    }
    case 'particleEmitter': {
      const emitters = (ensureEffects(stage).particleEmitters ??= []);
      const item: StageParticleEmitter = {
        id: idFor('particles', emitters),
        position: [0, 0, 0],
        size: [100, 50, 50],
        rate: 4,
        color: [1, 1, 1, 0.25],
      };
      emitters.push(item);
      return { kind, id: item.id };
    }
    case 'animation': {
      const animations = (stage.scene.animations ??= []);
      const item: StageAnimation = { id: idFor('animation', animations), tracks: [] };
      animations.push(item);
      return { kind, id: item.id };
    }
  }
};

/** Drop matching tracks, and the animations that leaves empty. One that had no tracks yet stays. */
const removeTracks = (
  stage: StageDocument,
  matches: (track: StageAnimation['tracks'][number]) => boolean
) => {
  stage.scene.animations = stage.scene.animations?.filter((animation) => {
    const kept = animation.tracks.filter((track) => !matches(track));
    const emptied = kept.length === 0 && animation.tracks.length > 0;
    animation.tracks = kept;
    return !emptied;
  });
};

export const removeStageSceneItem = (stage: StageDocument, selection: StageSelection): boolean => {
  if (selection.kind === 'stage' || !selection.id) return false;
  const id = selection.id.trim();
  const remove = <T extends { id: string }>(items: T[] | undefined) => {
    const index = items?.findIndex((item) => item.id.trim() === id) ?? -1;
    if (index < 0 || !items) return false;
    items.splice(index, 1);
    return true;
  };
  switch (selection.kind) {
    case 'model': {
      const removed = remove(stage.scene.models);
      if (!removed) return false;
      for (const collision of stage.scene.collision ?? []) {
        if (collision.model?.trim() === id) delete collision.model;
      }
      for (const emitter of stage.scene.effects?.particleEmitters ?? []) {
        if (emitter.target?.trim() === id) delete emitter.target;
      }
      if (stage.scene.effects?.pointLights) {
        stage.scene.effects.pointLights = stage.scene.effects.pointLights.filter(
          (light) => light.emissionSource?.model.trim() !== id
        );
      }
      removeTracks(
        stage,
        (track) =>
          (track.target.kind === 'model' || track.target.kind === 'material') &&
          track.target.id.trim() === id
      );
      return true;
    }
    case 'collision': {
      const removed = remove(stage.scene.collision);
      if (!removed) return false;
      removeTracks(
        stage,
        (track) => track.target.kind === 'collision' && track.target.id.trim() === id
      );
      return true;
    }
    case 'pointLight':
      return remove(stage.scene.effects?.pointLights);
    case 'fogVolume':
      return remove(stage.scene.effects?.fogVolumes);
    case 'particleEmitter':
      return remove(stage.scene.effects?.particleEmitters);
    case 'animation':
      return remove(stage.scene.animations);
  }
};

export const renameStageSceneItem = (
  stage: StageDocument,
  selection: StageSelection,
  requestedId: string
): StageSelection => {
  const nextId = requestedId.trim();
  if (selection.kind === 'stage' || !selection.id || !nextId) return selection;
  const oldId = selection.id.trim();
  const items = stageSceneItems(stage);
  const item = items.find(
    (entry) => entry.selection.kind === selection.kind && entry.selection.id?.trim() === oldId
  );
  const duplicate = items.some(
    (entry) =>
      entry !== item &&
      entry.selection.kind === selection.kind &&
      entry.selection.id?.trim() === nextId
  );
  if (!item || duplicate) return selection;

  const rename = <T extends { id: string }>(items: T[] | undefined) => {
    const target = items?.find((entry) => entry.id.trim() === oldId);
    if (target) target.id = nextId;
  };
  switch (selection.kind) {
    case 'model':
      rename(stage.scene.models);
      for (const collision of stage.scene.collision ?? [])
        if (collision.model?.trim() === oldId) collision.model = nextId;
      for (const emitter of stage.scene.effects?.particleEmitters ?? []) {
        if (emitter.target?.trim() === oldId) emitter.target = nextId;
      }
      for (const light of stage.scene.effects?.pointLights ?? []) {
        if (light.emissionSource?.model.trim() === oldId) light.emissionSource.model = nextId;
      }
      for (const animation of stage.scene.animations ?? []) {
        for (const track of animation.tracks) {
          if (
            (track.target.kind === 'model' || track.target.kind === 'material') &&
            track.target.id.trim() === oldId
          )
            track.target.id = nextId;
        }
      }
      break;
    case 'collision':
      rename(stage.scene.collision);
      for (const animation of stage.scene.animations ?? []) {
        for (const track of animation.tracks) {
          if (track.target.kind === 'collision' && track.target.id.trim() === oldId)
            track.target.id = nextId;
        }
      }
      break;
    case 'pointLight':
      rename(stage.scene.effects?.pointLights);
      break;
    case 'fogVolume':
      rename(stage.scene.effects?.fogVolumes);
      break;
    case 'particleEmitter':
      rename(stage.scene.effects?.particleEmitters);
      break;
    case 'animation':
      rename(stage.scene.animations);
      break;
  }
  return { ...selection, id: nextId };
};

export const renderStageFile = (originalText: string | undefined, stage: StageDocument): string => {
  const cleanOutput = `${JSON.stringify(stage, null, 2)}\n`;
  if (!originalText) return cleanOutput;

  const parseErrors: JSONC.ParseError[] = [];
  let original: Record<string, unknown> | null = null;
  try {
    const parsed = JSONC.parse(originalText, parseErrors);
    if (
      parseErrors.length === 0 &&
      parsed &&
      typeof parsed === 'object' &&
      !Array.isArray(parsed)
    ) {
      original = parsed as Record<string, unknown>;
    }
  } catch {
    // Fall through to the clean rendering below.
  }
  if (!original) {
    return cleanOutput;
  }
  let output = originalText;
  const update = (path: JSONC.JSONPath, before: unknown, after: unknown): void => {
    if (JSON.stringify(before) === JSON.stringify(after)) return;
    if (Array.isArray(before) && Array.isArray(after) && before.length === after.length) {
      // Reordered/replaced stable-ID entries need a fresh array; retaining
      // their old positions would attach comments to different scene objects.
      const sameIds = before.every((item, index) => {
        const next = after[index];
        return !item?.id || !next?.id || item.id === next.id;
      });
      if (sameIds) {
        before.forEach((item, index) => update([...path, index], item, after[index]));
        return;
      }
    } else if (
      before &&
      after &&
      typeof before === 'object' &&
      typeof after === 'object' &&
      !Array.isArray(before) &&
      !Array.isArray(after)
    ) {
      const oldObject = before as Record<string, unknown>;
      const newObject = after as Record<string, unknown>;
      const keys = new Set([...Object.keys(oldObject), ...Object.keys(newObject)]);
      for (const key of keys) update([...path, key], oldObject[key], newObject[key]);
      return;
    }
    output = JSONC.applyEdits(output, JSONC.modify(output, path, after, { formattingOptions }));
  };
  const keys = new Set([...Object.keys(original), ...Object.keys(stage)]);
  for (const key of keys) {
    const before = original[key];
    const after = stage[key as keyof StageDocument];
    if (JSON.stringify(before) === JSON.stringify(after)) continue;
    update([key], before, after);
  }
  return output.endsWith('\n') ? output : `${output}\n`;
};
