import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  addStageSceneItem,
  createStageDocument,
  parseStageDocument,
  removeStageSceneItem,
  renameStageSceneItem,
  renderStageFile,
  stageSceneItems,
  validateStageDocument,
} from '../stage/document';
import { StageSceneViewer } from '../app/StageSceneViewer';
import { StageInspector } from '../app/StageInspector';
import { StageTimeline } from '../app/StageTimeline';
import {
  evaluateStageAnimation,
  sampleStagePosition,
  stageAnimationDuration,
} from '../stage/animation';
import { cameraForStageBounds, stageWorldBounds } from '../stage/view';

describe('stage animation preview', () => {
  it('interpolates tracks and preserves collision segment dimensions', () => {
    const stage = createStageDocument('Fixture');
    addStageSceneItem(stage, 'model');
    addStageSceneItem(stage, 'model');
    stage.scene.collision![0].model = 'model-0';
    const animation = {
      id: 'moving',
      tracks: [
        {
          target: { kind: 'collision' as const, id: 'main-platform' },
          keyframes: [
            { time: 10, position: [0, 100] as [number, number] },
            { time: 0, position: [-200, 0] as [number, number] },
          ],
        },
        {
          target: { kind: 'model' as const, id: 'model-1' },
          keyframes: [
            { time: 0, position: [0, 0, 0] as [number, number, number] },
            { time: 10, position: [20, 40, 60] as [number, number, number] },
          ],
        },
      ],
    };

    expect(stageAnimationDuration(animation)).toBe(11);
    expect(sampleStagePosition(animation.tracks[1].keyframes, 5)).toEqual([10, 20, 30]);
    const preview = evaluateStageAnimation(stage, animation, 5);
    expect(preview.models.get('model-1')).toEqual([10, -20, 30]);
    expect(preview.models.get('model-0')).toEqual([100, 50, 0]);
    expect(preview.collision.get('main-platform')).toEqual({
      from: [-100, 50],
      to: [300, 50],
    });
  });

  it('uses an explicit duration and clamps outside the keyframe range', () => {
    const animation = {
      id: 'pause',
      duration: 30,
      tracks: [
        {
          target: { kind: 'model' as const, id: 'model-0' },
          keyframes: [
            { time: 4, position: [1, 2, 3] as [number, number, number] },
            { time: 8, position: [4, 5, 6] as [number, number, number] },
          ],
        },
      ],
    };
    expect(stageAnimationDuration(animation)).toBe(30);
    expect(sampleStagePosition(animation.tracks[0].keyframes, 0)).toEqual([1, 2, 3]);
    expect(sampleStagePosition(animation.tracks[0].keyframes, 20)).toEqual([4, 5, 6]);
  });

  it.each([
    { declarations: true, references: false },
    { declarations: false, references: true },
    { declarations: true, references: true },
  ])(
    'resolves padded identities without changing authored IDs: %j',
    ({ declarations, references }) => {
      const declaration = (id: string) => (declarations ? ` ${id} ` : id);
      const reference = (id: string) => (references ? `\t${id} ` : id);
      const stage = createStageDocument('Padded references');
      addStageSceneItem(stage, 'model');
      addStageSceneItem(stage, 'model');
      stage.scene.models!.forEach((model) => (model.id = declaration(model.id)));
      const collision = stage.scene.collision![0];
      collision.id = declaration(collision.id);
      collision.model = reference('model-0');
      const animation = {
        id: 'move',
        tracks: [
          {
            target: { kind: 'collision' as const, id: reference('main-platform') },
            keyframes: [
              { time: 0, position: [-200, 0] as [number, number] },
              { time: 10, position: [0, 100] as [number, number] },
            ],
          },
          {
            target: { kind: 'model' as const, id: reference('model-1') },
            keyframes: [
              { time: 0, position: [0, 0, 0] as [number, number, number] },
              { time: 10, position: [20, 40, 60] as [number, number, number] },
            ],
          },
        ],
      };
      stage.scene.animations = [animation];
      const authored = structuredClone(stage);
      expect(validateStageDocument(stage)).toEqual([]);
      const preview = evaluateStageAnimation(stage, animation, 5);
      expect(preview.models.get(declaration('model-0'))).toEqual([100, 50, 0]);
      expect(preview.models.get(declaration('model-1'))).toEqual([10, -20, 30]);
      expect(preview.collision.get(collision.id)).toEqual({ from: [-100, 50], to: [300, 50] });
      expect(stageWorldBounds(stage)).toEqual({ minX: -200, minY: 0, maxX: 400, maxY: 100 });
      expect(stage).toEqual(authored);
    }
  );
});

describe('stage viewport framing', () => {
  it('fits collision, spawn metadata, and moving-platform extents', () => {
    const stage = createStageDocument('Fit');
    stage.spawns.push({ x: 300, y: 100, face: true });
    stage.scene.animations = [
      {
        id: 'move',
        tracks: [
          {
            target: { kind: 'collision', id: 'main-platform' },
            keyframes: [{ time: 10, position: [-500, -80] }],
          },
        ],
      },
    ];
    stage.scene.models = [
      { id: 'shell', primitive: { type: 'box' }, position: [0, 0, 0], size: [5000, 5000, 5000] },
    ];

    const bounds = stageWorldBounds(stage);
    expect(bounds).toEqual({ minX: -500, minY: -80, maxX: 300, maxY: 100 });
    const camera = cameraForStageBounds(bounds, 1000, 600);
    expect(camera.scale).toBeCloseTo(0.975);
    expect(camera.x).toBeCloseTo(0.195);
    expect(camera.y).toBeCloseTo(-0.0325);
  });

  it('frames model-only scenes using runtime Y-up positions and half-extents', () => {
    const stage = createStageDocument('Models');
    stage.anchors = [];
    stage.entrances = [];
    stage.spawns = [];
    stage.scene.collision = [];
    stage.scene.models = [
      {
        id: 'box',
        primitive: { type: 'box' },
        position: [10, 20, 0],
        size: [30, 40, 5],
      },
    ];

    expect(stageWorldBounds(stage)).toEqual({ minX: -20, minY: -60, maxX: 40, maxY: 20 });
  });
});

describe('stage document operations', () => {
  it('preserves static platform references across edits and saves', () => {
    const stage = createStageDocument('Platform fixture');
    const deck = addStageSceneItem(stage, 'model');
    stage.scene.platformModels = [' model-0 '];
    const source = renderStageFile(undefined, stage);
    const renamed = renameStageSceneItem(stage, deck, 'deck');
    const saved = parseStageDocument(renderStageFile(source, stage));
    expect(saved.issues).toEqual([]);
    expect(saved.document?.scene.platformModels).toEqual(['deck']);
    stage.scene.platformModels.push(' deck ', 'absent');
    expect(validateStageDocument(stage).map((issue) => issue.path)).toEqual([
      '/scene/platformModels/1',
      '/scene/platformModels/2',
    ]);
    expect(removeStageSceneItem(stage, renamed)).toBe(true);
    expect(stage.scene.platformModels).toEqual(['absent']);
  });

  it('preserves authored skies when editing a stage and rejects invalid sky ranges', () => {
    const stage = createStageDocument('Moonlit harbor');
    stage.lighting = {
      sky: {
        zenithColor: [0.01, 0.02, 0.04],
        horizonColor: [0.08, 0.1, 0.15],
        groundColor: [0.02, 0.03, 0.05],
        horizonHeight: -0.06,
        gradientPower: 0.7,
        sunDirection: [0.32, -0.24, 1],
        sunColor: [0.5, 0.55, 0.62],
        sunRadius: 1.2,
        cloudColor: [0.07, 0.065, 0.095],
        cloudCoverage: 0.38,
        cloudScale: 2.5,
        stars: 0.35,
      },
    };
    const source = '// sky note\n' + JSON.stringify(stage);
    stage.name = 'Open harbor';
    addStageSceneItem(stage, 'model');
    const saved = renderStageFile(source, stage);
    const parsed = parseStageDocument(saved);
    expect(parsed.issues).toEqual([]);
    expect(parsed.document?.lighting?.sky).toEqual(stage.lighting.sky);
    expect(saved).toContain('// sky note');
    stage.lighting.sky!.cloudCoverage = 2;
    expect(validateStageDocument(stage)).toEqual(
      expect.arrayContaining([expect.objectContaining({ path: '/lighting/sky/cloudCoverage' })])
    );
  });

  it('preserves nested JSONC comments and unrelated fields while editing interactions', () => {
    const stage = createStageDocument('Commented hazards');
    stage.scene.collision![0].hazard = { damage: 12, knockback: 18, cooldown: 45 };
    stage.scene.collision![0].properties = { authorNote: 'Keep this metadata' };
    stage.scene.windZones = [
      { id: 'updraft', from: [-100, -280], to: [100, -40], wind: [0, -0.1] },
    ];
    const source = `// file note\n${JSON.stringify(stage, null, 2)}`
      .replace('"schemaVersion": 2,', '"schemaVersion": 2, // scene note')
      .replace('"damage": 12,', '"damage": 12, // damage note')
      .replace('"windZones": [', '// untouched wind note\n"windZones": [');
    stage.scene.collision![0].friction = 0.995;
    stage.scene.collision![0].hazard.damage = 18;
    delete stage.scene.collision![0].hazard.cooldown;
    const output = renderStageFile(source, stage);
    expect(output).toContain('// file note');
    expect(output).toContain('// scene note');
    expect(output).toContain('// damage note');
    expect(output).toContain('// untouched wind note');
    expect(parseStageDocument(output).document).toEqual(stage);
    expect(renderStageFile(output, stage)).toBe(output);
  });

  it('round-trips structural array edits without reassigning stable-ID comments', () => {
    const stage = createStageDocument('Array edits');
    addStageSceneItem(stage, 'collision');
    const source = `// header\n${JSON.stringify(stage, null, 2)}`.replace(
      '"id": "main-platform",',
      '"id": "main-platform", // original platform note'
    );
    stage.scene.collision!.reverse();
    const reordered = renderStageFile(source, stage);
    expect(reordered).toContain('// header');
    expect(reordered).not.toContain('// original platform note');
    expect(parseStageDocument(reordered).document).toEqual(stage);
    stage.scene.collision!.pop();
    const removed = renderStageFile(reordered, stage);
    expect(parseStageDocument(removed).document).toEqual(stage);
    addStageSceneItem(stage, 'collision');
    expect(parseStageDocument(renderStageFile(removed, stage)).document).toEqual(stage);
  });

  it('creates and parses a schema-v2 stage', () => {
    const stage = createStageDocument('Fixture');
    expect(validateStageDocument(stage)).toEqual([]);

    const parsed = parseStageDocument(`// stage comment\n${JSON.stringify(stage)}`);
    expect(parsed.issues).toEqual([]);
    expect(parsed.document?.name).toBe('Fixture');
    expect(parsed.document?.scene.schemaVersion).toBe(2);
  });

  it('validates and preserves stage interactions', () => {
    const stage = createStageDocument('Hazards');
    stage.scene.collision![0].friction = 0.995;
    stage.scene.collision![0].hazard = {
      damage: 12,
      knockback: 18,
      angle: 75,
      cooldown: 45,
      cooldownGroup: 'moving hazard',
      meteor: true,
    };
    stage.scene.windZones = [
      { id: 'updraft', from: [-100, -280], to: [100, -40], wind: [0, -0.1] },
    ];

    expect(validateStageDocument(stage)).toEqual([]);
    const output = renderStageFile('', stage);
    const parsed = parseStageDocument(output);
    expect(parsed.issues).toEqual([]);
    expect(parsed.document?.scene.collision?.[0].friction).toBe(0.995);
    expect(parsed.document?.scene.collision?.[0].hazard).toEqual(stage.scene.collision![0].hazard);
    expect(parsed.document?.scene.windZones).toEqual(stage.scene.windZones);

    stage.scene.windZones.push({ ...stage.scene.windZones[0] });
    expect(
      validateStageDocument(stage).some((issue) => issue.message.includes('duplicate id'))
    ).toBe(true);
    stage.scene.windZones.pop();
    stage.scene.collision![0].hazard = { damage: 1, cooldownGroup: '  ' };
    expect(validateStageDocument(stage).length).toBeGreaterThan(0);
    stage.scene.collision![0].hazard = { instantKO: true };
    expect(validateStageDocument(stage)).toEqual([]);
    stage.scene.collision![0].hazard = { damage: 1, instantKO: true } as never;
    expect(validateStageDocument(stage).length).toBeGreaterThan(0);
    stage.scene.collision![0].hazard = { damage: 1, meteor: true } as never;
    expect(validateStageDocument(stage).length).toBeGreaterThan(0);
  });

  it('preserves and validates shared model palettes through ordinary stage saves', () => {
    const stage = createStageDocument('Palettes');
    addStageSceneItem(stage, 'model');
    stage.scene.palettes = {
      orbital: {
        colors: {
          armor: { rgba: [0.7, 0.6, 0.5, 1] },
          edge: {
            rgba: [0.9, 0.4, 0.1, 1],
            material: {
              emissiveColor: 'palette',
              emissiveStrength: 0.05,
              detailMotion: 'emission-wave',
            },
          },
        },
        material: { detail: 'brushed', detailMapping: 'box', roughness: 0.6 },
      },
    };
    const model = stage.scene.models![0];
    model.palette = 'orbital';
    model.paletteSlots = { PrimitiveDefault: 'edge' };
    model.paletteOverrides = {
      colors: { edge: { rgba: [0.3, 0.8, 0.5, 1], material: { detailMotion: null } } },
    };
    expect(validateStageDocument(stage)).toEqual([]);
    const saved = renderStageFile('// palette note\n' + JSON.stringify(stage), stage);
    expect(saved).toContain('// palette note');
    expect(parseStageDocument(saved).document).toEqual(stage);
    model.palette = 'unknown';
    expect(
      validateStageDocument(stage).some((issue) => issue.message.includes('unknown palette'))
    ).toBe(true);
    model.palette = stage.scene.palettes.orbital;
    model.paletteSlots.PrimitiveDefault = 'missing';
    expect(
      validateStageDocument(stage).some((issue) => issue.message.includes('unknown palette color'))
    ).toBe(true);
    model.paletteSlots.PrimitiveDefault = 'edge';
    model.palette.colors.edge.rgba[0] = 2;
    expect(validateStageDocument(stage).length).toBeGreaterThan(0);
  });

  it('preserves regional optical materials and directional stage particles through saves', () => {
    const stage = createStageDocument('Surfaces');
    addStageSceneItem(stage, 'model');
    const model = stage.scene.models![0];
    model.particleCollider = false;
    model.materialSlots = {
      PrimitiveDefault: {
        file: 'stage_facades.mtl',
        name: 'StageFacadeInset',
        transmission: 0.7,
        opacity: 1,
        ior: 1.46,
        thickness: 3,
        attenuationColor: [0.3, 0.7, 0.9],
        attenuationDistance: 24,
        abbeNumber: 55,
        subsurfaceWeight: 0.2,
        subsurfaceRadius: 2,
        subsurfaceColor: [0.4, 0.8, 1],
        detail: 'mineral',
        detailMapping: 'box',
        detailOffsetU: 0.4,
        detailNormalScale: 0.05,
        detailMotion: 'sheen-wave',
        filmThickness: 220,
      },
    };
    stage.scene.effects = {
      particleEmitters: [
        { id: 'rain', target: model.id, sprite: 'soft', velocityStretch: 3, rate: 12 },
        { id: 'bubbles', sprite: 'bubble', rate: 8 },
      ],
    };
    expect(validateStageDocument(stage)).toEqual([]);
    const saved = renderStageFile('// preserved stage note\n' + JSON.stringify(stage), stage);
    expect(saved).toContain('// preserved stage note');
    expect(parseStageDocument(saved).document).toEqual(stage);
    stage.scene.effects.particleEmitters![1].sprite = 'sphere' as never;
    expect(validateStageDocument(stage).length).toBeGreaterThan(0);
    stage.scene.effects.particleEmitters![1].sprite = 'bubble';
    stage.scene.effects.particleEmitters![0].velocityStretch = 65;
    expect(validateStageDocument(stage).some((issue) => issue.message.includes('<= 64'))).toBe(
      true
    );
  });

  it('opens and saves stages with caustics, pulsing sky fog and current particle sprites', () => {
    const stage = createStageDocument('Scenery effects');
    stage.lighting = {
      ...stage.lighting,
      caustics: {
        center: [0, -10, 0],
        halfSize: [20, 30, 40],
        color: [0.2, 0.4, 0.6],
        wavelength: 40,
      },
    };
    stage.scene.effects = {
      fogVolumes: [
        { id: 'fog', affectsSky: true, densityPulse: { period: 12, amount: 0.25, phase: 0.3 } },
      ],
      particleEmitters: (['spark', 'crystal', 'mineral', 'metal', 'ember'] as const).map(
        (sprite) => ({
          id: sprite,
          sprite,
        })
      ),
    };

    const source = JSON.stringify(stage);
    const opened = parseStageDocument(source);
    expect(opened.issues).toEqual([]);
    expect(opened.document).toEqual(stage);
    const renamed = { ...opened.document!, name: 'Edited scenery' };
    const saved = parseStageDocument(renderStageFile(source, renamed));
    expect(saved.issues).toEqual([]);
    expect(saved.document).toEqual({ ...stage, name: 'Edited scenery' });
  });

  it('preserves mesh maps and smooth clearcoat in saved palettes', () => {
    const stage = createStageDocument('Finishes');
    addStageSceneItem(stage, 'model');
    const model = stage.scene.models![0];
    model.palette = {
      colors: {
        rim: {
          rgba: [0.24, 0.28, 0.32, 1],
          material: { surfaceMap: 'longboat-rim', smoothClearcoat: true },
        },
      },
    };
    model.paletteSlots = { PrimitiveDefault: 'rim' };
    expect(validateStageDocument(stage)).toEqual([]);
    expect(parseStageDocument(renderStageFile(JSON.stringify(stage), stage)).document).toEqual(
      stage
    );
    model.palette.colors.rim.material!.filmThickness = 421;
    expect(validateStageDocument(stage).some((issue) => issue.message.includes('<= 420'))).toBe(
      true
    );
  });

  it('rejects structurally invalid documents before rendering', () => {
    const parsed = parseStageDocument('{ "name": "Incomplete" }');
    expect(parsed.document).toBeNull();
    expect(parsed.issues.length).toBeGreaterThan(0);
  });

  it('adds, renames, and removes scene objects while preserving references', () => {
    const stage = createStageDocument('Fixture');
    const modelSelection = addStageSceneItem(stage, 'model');
    const modelId = modelSelection.id!;
    stage.scene.collision![0].model = modelId;
    const emitterSelection = addStageSceneItem(stage, 'particleEmitter');
    stage.scene.effects!.particleEmitters![0].target = modelId;
    const animationSelection = addStageSceneItem(stage, 'animation');
    stage.scene.animations![0].tracks.push({
      target: { kind: 'model', id: modelId },
      keyframes: [{ time: 0, position: [0, 0, 0] }],
    });

    const renamed = renameStageSceneItem(stage, modelSelection, 'moving-platform');
    expect(renamed.id).toBe('moving-platform');
    expect(stage.scene.collision![0].model).toBe('moving-platform');
    expect(stage.scene.effects!.particleEmitters![0].target).toBe('moving-platform');
    expect(stage.scene.animations![0].tracks[0].target.id).toBe('moving-platform');
    expect(validateStageDocument(stage)).toEqual([]);

    expect(removeStageSceneItem(stage, emitterSelection)).toBe(true);
    expect(removeStageSceneItem(stage, animationSelection)).toBe(true);
    expect(stageSceneItems(stage).some((item) => item.selection.id === emitterSelection.id)).toBe(
      false
    );
  });

  it('removes references and orphaned animations with deleted targets', () => {
    const stage = createStageDocument('Fixture');
    const model = addStageSceneItem(stage, 'model');
    stage.scene.collision![0].model = model.id;
    addStageSceneItem(stage, 'particleEmitter');
    stage.scene.effects!.particleEmitters![0].target = model.id;
    addStageSceneItem(stage, 'animation');
    stage.scene.animations![0].tracks.push({
      target: { kind: 'model', id: model.id! },
      keyframes: [{ time: 0, position: [0, 0, 0] }],
    });

    expect(removeStageSceneItem(stage, model)).toBe(true);
    expect(stage.scene.collision![0].model).toBeUndefined();
    expect(stage.scene.effects!.particleEmitters![0].target).toBeUndefined();
    expect(stage.scene.animations).toEqual([]);
    expect(validateStageDocument(stage)).toEqual([]);
  });

  it('keeps a new animation without tracks when other items are deleted', () => {
    const stage = createStageDocument('Fixture');
    const model = addStageSceneItem(stage, 'model');
    const collision = addStageSceneItem(stage, 'collision');
    const animation = addStageSceneItem(stage, 'animation');

    expect(removeStageSceneItem(stage, model)).toBe(true);
    expect(removeStageSceneItem(stage, collision)).toBe(true);
    expect(stage.scene.animations).toEqual([{ id: animation.id, tracks: [] }]);
  });

  it('preserves untouched JSONC comments when saving', () => {
    const stage = createStageDocument('Before');
    const original = `{
  // keep this stage note
  "name": "Before",
  "order": 0,
  "anchors": [{"x": 0, "y": 0, "weight": 1}],
  "entrances": [],
  "spawns": [],
  "scene": {"schemaVersion": 2, "collision": []}
}\n`;
    stage.name = 'After';
    const output = renderStageFile(original, stage);
    expect(output).toContain('// keep this stage note');
    expect(parseStageDocument(output).document?.name).toBe('After');
  });

  it('falls back to clean JSON when the original stage is malformed', () => {
    const stage = createStageDocument('After');
    const output = renderStageFile('{ "name": "Before",', stage);
    expect(JSON.parse(output)).toEqual(stage);
  });

  it('reports broken stable-id references', () => {
    const stage = createStageDocument('Broken');
    stage.scene.collision![0].model = 'missing-model';
    expect(
      validateStageDocument(stage).some((issue) => issue.message.includes('unknown model'))
    ).toBe(true);
  });

  it('reports ambiguous bounds, ranges, and keyframe timing', () => {
    const stage = createStageDocument('Broken');
    stage.blastLeft = 100;
    stage.blastRight = -100;
    stage.blastTop = 50;
    stage.blastBottom = -50;
    const emitter = addStageSceneItem(stage, 'particleEmitter');
    stage.scene.effects!.particleEmitters![0].radius = [4, 2];
    const animation = addStageSceneItem(stage, 'animation');
    stage.scene.animations![0].tracks.push({
      target: { kind: 'collision', id: 'main-platform' },
      keyframes: [
        { time: 3, position: [0, 0] },
        { time: 3, position: [1, 1] },
      ],
    });

    const messages = validateStageDocument(stage).map((issue) => issue.message);
    expect(messages).toContain('must resolve left of blastRight');
    expect(messages).toContain('must resolve above blastBottom');
    expect(messages).toContain('minimum must not exceed maximum');
    expect(messages).toContain('duplicate keyframe time 3');
    expect(emitter.id).toBeTruthy();
    expect(animation.id).toBeTruthy();
  });

  it('validates blast bounds after applying positive or negative stage scale', () => {
    const stage = createStageDocument('Bounds');
    stage.blastLeft = -100;
    stage.blastRight = 100;
    stage.blastTop = -80;
    stage.blastBottom = 60;
    expect(validateStageDocument(stage)).toEqual([]);

    stage.scaleY = -1;
    stage.blastTop = 80;
    stage.blastBottom = -60;
    expect(validateStageDocument(stage)).toEqual([]);
  });

  it('rejects partial blast bounds and runtime no-op numeric values', () => {
    const stage = createStageDocument('Broken');
    stage.blastLeft = -100;
    stage.scaleX = 0;
    const animation = addStageSceneItem(stage, 'animation');
    stage.scene.animations![0].speed = 0;

    const issues = validateStageDocument(stage);
    expect(issues.some((issue) => issue.message.includes('must have properties'))).toBe(true);
    expect(issues.filter((issue) => issue.message.includes('must NOT be valid'))).toHaveLength(2);
    expect(animation.id).toBeTruthy();
  });

  it('rejects target coordinate dimensions and unreachable durations', () => {
    const stage = createStageDocument('Animation validation');
    const model = addStageSceneItem(stage, 'model');
    addStageSceneItem(stage, 'animation');
    stage.scene.animations![0].duration = 5;
    stage.scene.animations![0].tracks.push({
      target: { kind: 'model', id: model.id! },
      keyframes: [{ time: 6, position: [0, 0] }],
    });

    const messages = validateStageDocument(stage).map((issue) => issue.message);
    expect(messages).toContain('model keyframes must have exactly 3 coordinates');
    expect(messages).toContain('must include the final keyframe at time 6');
  });
});

describe('stage editor rendering', () => {
  it('renders the scene canvas, inspector, and animation timeline', () => {
    const stage = createStageDocument('Fixture');
    addStageSceneItem(stage, 'model');
    addStageSceneItem(stage, 'pointLight');
    addStageSceneItem(stage, 'fogVolume');
    addStageSceneItem(stage, 'particleEmitter');
    const animation = addStageSceneItem(stage, 'animation');
    stage.scene.animations![0].tracks.push({
      target: { kind: 'collision', id: 'main-platform' },
      keyframes: [{ time: 0, position: [-200, 0] }],
    });
    stage.blastLeft = -590;
    stage.blastTop = 730;
    stage.blastRight = 590;
    stage.blastBottom = -425;
    stage.scaleY = -1;
    const noop = vi.fn();

    const canvas = renderToStaticMarkup(
      <StageSceneViewer
        stage={stage}
        selection={{ kind: 'collision', id: 'main-platform' }}
        camera={{ x: 0, y: 0, scale: 1 }}
        onSelect={noop}
        onCameraChange={noop}
        onChange={noop}
        showGrid
      />
    );
    expect(canvas).toContain('<svg');
    expect(canvas).toContain('stage-grid');
    expect(canvas).toContain('height="1155"');
    expect(canvas).toContain('stageEntranceMarker');

    const inspector = renderToStaticMarkup(
      <StageInspector
        stage={stage}
        selection={{ kind: 'collision', id: 'main-platform' }}
        issues={[]}
        onSelectionChange={noop}
        onChange={noop}
      />
    );
    expect(inspector).toContain('blastZone');
    expect(inspector).toContain('leftGrabbable');

    const stageInspector = renderToStaticMarkup(
      <StageInspector
        stage={stage}
        selection={{ kind: 'stage' }}
        issues={[]}
        onSelectionChange={noop}
        onChange={noop}
      />
    );
    expect(stageInspector).toContain('Camera anchors');
    expect(stageInspector).toContain('Set common bounds');

    const timeline = renderToStaticMarkup(
      <StageTimeline
        stage={stage}
        selection={animation}
        frame={0}
        playing={false}
        onFrameChange={noop}
        onPlayingChange={noop}
        onChange={noop}
      />
    );
    expect(timeline).toContain('main-platform');
    expect(timeline).toContain('keyframe');
  });

  it('renders model coordinates and sizes the way the game runtime does', () => {
    const stage = createStageDocument('Fixture');
    stage.scene.models = [
      {
        id: 'box',
        primitive: { type: 'box' },
        position: [10, 20, 0],
        size: [30, 40, 5],
      },
    ];
    const noop = vi.fn();
    const canvas = renderToStaticMarkup(
      <StageSceneViewer
        stage={stage}
        selection={{ kind: 'model', id: 'box' }}
        camera={{ x: 0, y: 0, scale: 1 }}
        onSelect={noop}
        onCameraChange={noop}
        onChange={noop}
        showGrid={false}
      />
    );
    const inspector = renderToStaticMarkup(
      <StageInspector
        stage={stage}
        selection={{ kind: 'model', id: 'box' }}
        issues={[]}
        onSelectionChange={noop}
        onChange={noop}
      />
    );

    expect(canvas).toContain('<rect x="-20" y="-60" width="60" height="80"');
    expect(inspector).toContain('Model positions use Y-up');
  });
});

it('preserves and previews collision rotation tracks and their shared hull', () => {
  const stage = createStageDocument('Rotation fixture');
  delete stage.scaleX;
  delete stage.scaleY;
  stage.scene.models = [
    { id: 'beam', primitive: { type: 'box' }, position: [0, 0, 0], size: [100, 5, 20] },
  ];
  stage.scene.collision = [
    { id: 'deck', from: [-100, -5], to: [100, -5], flags: ['top', 'solid'], model: 'beam' },
    { id: 'underside', from: [-100, 5], to: [100, 5], flags: ['bottom', 'solid'], model: 'beam' },
  ];
  stage.scene.animations = [
    {
      id: 'rotate',
      duration: 120,
      tracks: [
        {
          target: { kind: 'collision', id: 'deck', property: 'rotation' },
          pivot: [0, 0],
          keyframes: [
            { time: 0, angle: 0 },
            { time: 120, angle: 1, offset: [20, 0] },
          ],
        },
      ],
    },
  ];
  expect(validateStageDocument(stage)).toEqual([]);
  const saved = renderStageFile(undefined, stage);
  const restored = parseStageDocument(saved);
  expect(restored.issues).toEqual([]);
  expect(restored.document?.scene.animations).toEqual(stage.scene.animations);
  const preview = evaluateStageAnimation(stage, stage.scene.animations[0], 60);
  expect(preview.collision.get('deck')?.from[0]).toBeCloseTo(15);
  expect(preview.collision.get('deck')?.from[1]).toBeCloseTo(-100);
  expect(preview.collision.get('underside')?.from[0]).toBeCloseTo(5);
  expect(preview.models.get('beam')).toEqual([10, 0, 0]);
  expect(preview.rotations.get('beam')).toBeCloseTo(Math.PI / 2);
  const bounds = stageWorldBounds(stage);
  expect(bounds.maxX).toBeGreaterThan(120);
  expect(bounds.minY).toBeLessThan(-100);
  const markup = renderToStaticMarkup(
    <StageTimeline
      stage={stage}
      selection={{ kind: 'animation', id: 'rotate' }}
      frame={60}
      playing={false}
      onFrameChange={() => {}}
      onPlayingChange={() => {}}
      onChange={() => {}}
    />
  );
  expect(markup).toContain('half-turn units');
  stage.scene.animations[0].tracks.push({
    target: { kind: 'collision', id: 'underside' },
    keyframes: [{ time: 0, position: [0, 0] }],
  });
  expect(
    validateStageDocument(stage).some((issue) => issue.message.includes('exclusively own'))
  ).toBe(true);
  stage.scene.animations[0].tracks.pop();
  stage.scaleX = 2;
  expect(validateStageDocument(stage).some((issue) => issue.message.includes('unscaled'))).toBe(
    true
  );
  delete stage.scaleX;
  renameStageSceneItem(stage, { kind: 'collision', id: 'deck' }, 'renamed');
  expect(stage.scene.animations[0].tracks[0].target.id).toBe('renamed');
});
